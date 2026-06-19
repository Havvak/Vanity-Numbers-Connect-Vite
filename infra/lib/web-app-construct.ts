import * as path from 'path';
import { Duration, Fn, RemovalPolicy } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
// apigatewayv2 graduated to stable in aws-cdk-lib (>=2.158) — no alpha package.
import { HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';

export interface WebAppProps {
  /** The shared call-records table; the read Lambda Queries its byRecency GSI. */
  table: dynamodb.ITable;
}

/**
 * All resources backing the "last 5 callers" SPA:
 *   S3 (private) + CloudFront (OAC) host the static site, and an HTTP API +
 *   read Lambda serve GET /api/callers. CloudFront routes /api/* to the API so
 *   the SPA and its API share one origin (same-origin -> no CORS).
 */
export class WebApp extends Construct {
  public readonly distributionDomainName: string;
  public readonly bucketName: string;
  public readonly httpApiUrl: string;

  constructor(scope: Construct, id: string, props: WebAppProps) {
    super(scope, id);

    const repoRoot = path.join(__dirname, '../..');

    // --- Read Lambda ------------------------------------------------------
    const logGroup = new logs.LogGroup(this, 'WebFunctionLogs', {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const readFn = new NodejsFunction(this, 'WebFunction', {
      runtime: lambda.Runtime.NODEJS_20_X,
      // Lambda source lives at the repo root, outside the CDK app folder.
      projectRoot: repoRoot,
      depsLockFilePath: path.join(repoRoot, 'package-lock.json'),
      entry: path.join(repoRoot, 'lambda/web/handler.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: Duration.seconds(10),
      logGroup,
      environment: {
        TABLE_NAME: props.table.tableName,
        GSI_NAME: 'byRecency',
      },
      bundling: {
        minify: true,
        sourceMap: true,
        target: 'node20',
      },
    });

    // Least privilege: the handler only ever issues a single Query against the
    // byRecency GSI, so grant exactly dynamodb:Query — not the broader read set
    // (GetItem/Scan/BatchGet) that grantReadData would add — scoped to the table
    // and its indexes (a GSI Query is authorized on the index ARN).
    readFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['dynamodb:Query'],
        resources: [props.table.tableArn, `${props.table.tableArn}/index/*`],
      }),
    );

    // --- HTTP API ---------------------------------------------------------
    const httpApi = new HttpApi(this, 'WebHttpApi');
    httpApi.addRoutes({
      path: '/api/callers',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('CallersIntegration', readFn),
    });

    // --- SPA bucket -------------------------------------------------------
    // Private bucket — content is served only through CloudFront via OAC.
    const bucket = new s3.Bucket(this, 'WebBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // --- CloudFront -------------------------------------------------------
    // apiEndpoint is "https://{id}.execute-api.{region}.amazonaws.com"; split on
    // '/' and take index 2 to get just the hostname for the HttpOrigin.
    const apiHost = Fn.select(2, Fn.split('/', httpApi.apiEndpoint));

    const distribution = new cloudfront.Distribution(this, 'WebDistribution', {
      defaultRootObject: 'index.html',
      defaultBehavior: {
        // Modern Origin Access Control (OAC), not legacy OAI.
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      additionalBehaviors: {
        // Single-origin design: the SPA and /api live on the same CloudFront
        // domain, so the browser makes same-origin requests -> no CORS needed.
        '/api/*': {
          origin: new origins.HttpOrigin(apiHost),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy:
            cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        },
      },
      // SPA fallback: route client-side paths (and access-denied/missing keys)
      // back to index.html with a 200 so the router can handle them.
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
      ],
    });

    // --- Deploy the built SPA --------------------------------------------
    // NOTE: web/dist must be built (`npm --prefix web run build`) BEFORE
    // `cdk synth`/`deploy` — Source.asset is staged at synth time, so a missing
    // or stale dist will fail synth or deploy the wrong bundle.
    new s3deploy.BucketDeployment(this, 'WebDeployment', {
      sources: [s3deploy.Source.asset(path.join(__dirname, '../../web/dist'))],
      destinationBucket: bucket,
      distribution,
      distributionPaths: ['/*'],
    });

    this.distributionDomainName = distribution.distributionDomainName;
    this.bucketName = bucket.bucketName;
    this.httpApiUrl = httpApi.apiEndpoint;
  }
}
