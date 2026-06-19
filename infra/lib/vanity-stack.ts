import * as path from 'path';
import * as fs from 'fs';
import {
  Stack,
  StackProps,
  CfnOutput,
  Duration,
  RemovalPolicy,
} from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as connect from 'aws-cdk-lib/aws-connect';
import { WebApp } from './web-app-construct';

export interface VanityStackProps extends StackProps {
  /** Globally-unique, DNS-friendly alias for the Amazon Connect instance. */
  instanceAlias: string;
}

const LAMBDA_ARN_PLACEHOLDER = '__VANITY_LAMBDA_ARN__';

export class VanityStack extends Stack {
  constructor(scope: Construct, id: string, props: VanityStackProps) {
    super(scope, id, props);

    // --- DynamoDB ---------------------------------------------------------
    // On-demand billing suits spiky, unpredictable call volume with no capacity
    // planning. PK is callerNumber only: one item per caller, upserted each call.
    // The byRecency GSI (constant recordType PK + timestamp SK) returns the
    // most-recent distinct callers without a scan.
    const table = new dynamodb.Table(this, 'VanityTable', {
      partitionKey: { name: 'callerNumber', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      // DESTROY is fine for a demo/reviewer teardown; production would RETAIN.
      removalPolicy: RemovalPolicy.DESTROY,
    });

    table.addGlobalSecondaryIndex({
      indexName: 'byRecency',
      partitionKey: { name: 'recordType', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'timestamp', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // --- Web app ----------------------------------------------------------
    // Static SPA (S3 + CloudFront) plus an HTTP API + read Lambda that Queries
    // the byRecency GSI for the "last 5 callers" view.
    const web = new WebApp(this, 'WebApp', { table });

    // --- Lambda -----------------------------------------------------------
    const repoRoot = path.join(__dirname, '../..');
    const logGroup = new logs.LogGroup(this, 'VanityFunctionLogs', {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const vanityFn = new NodejsFunction(this, 'VanityFunction', {
      runtime: lambda.Runtime.NODEJS_20_X,
      // Lambda source lives at the repo root, outside the CDK app folder.
      projectRoot: repoRoot,
      depsLockFilePath: path.join(repoRoot, 'package-lock.json'),
      entry: path.join(repoRoot, 'lambda/vanity/handler.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: Duration.seconds(8),
      logGroup,
      environment: {
        TABLE_NAME: table.tableName,
      },
      bundling: {
        minify: true,
        sourceMap: true,
        target: 'node20',
        // Inline the wordlist .txt files into the bundle as strings.
        loader: { '.txt': 'text' },
      },
    });

    // Least privilege: the function only needs to write call records.
    table.grantWriteData(vanityFn);

    // --- Amazon Connect ---------------------------------------------------
    const instance = new connect.CfnInstance(this, 'ConnectInstance', {
      identityManagementType: 'CONNECT_MANAGED',
      instanceAlias: props.instanceAlias,
      attributes: {
        inboundCalls: true,
        outboundCalls: false,
      },
    });

    // Allow this specific Connect instance to invoke the Lambda.
    vanityFn.addPermission('AllowConnectInvoke', {
      principal: new iam.ServicePrincipal('connect.amazonaws.com'),
      sourceArn: instance.attrArn,
    });

    // Register the Lambda with the instance so contact flows can call it.
    const association = new connect.CfnIntegrationAssociation(this, 'LambdaAssociation', {
      instanceId: instance.attrArn,
      integrationType: 'LAMBDA_FUNCTION',
      integrationArn: vanityFn.functionArn,
    });

    // Read the flow definition and inject the deployed Lambda ARN (a CDK token,
    // resolved to a CloudFormation Fn::Join at synth time).
    const flowContent = fs
      .readFileSync(path.join(__dirname, '../../contact-flow/vanity-flow.json'), 'utf8')
      .replace(LAMBDA_ARN_PLACEHOLDER, vanityFn.functionArn);

    const contactFlow = new connect.CfnContactFlow(this, 'VanityFlow', {
      instanceArn: instance.attrArn,
      name: 'Vanity Numbers',
      type: 'CONTACT_FLOW',
      content: flowContent,
    });
    // The flow can only invoke the Lambda once the association exists.
    contactFlow.node.addDependency(association);

    // --- Outputs ----------------------------------------------------------
    new CfnOutput(this, 'ConnectInstanceArn', { value: instance.attrArn });
    new CfnOutput(this, 'ConnectInstanceId', { value: instance.ref });
    new CfnOutput(this, 'ConnectInstanceAlias', { value: props.instanceAlias });
    new CfnOutput(this, 'ContactFlowArn', { value: contactFlow.ref });
    new CfnOutput(this, 'VanityTableName', { value: table.tableName });
    new CfnOutput(this, 'VanityFunctionName', { value: vanityFn.functionName });
    new CfnOutput(this, 'WebAppUrl', {
      value: `https://${web.distributionDomainName}`,
      description: 'Open this in a browser — the web app (SPA + /api/callers) is served entirely here.',
    });
    new CfnOutput(this, 'WebBucketName', {
      value: web.bucketName,
      description: 'Private S3 bucket holding the built SPA (served only via CloudFront/OAC).',
    });
    new CfnOutput(this, 'WebApiUrl', {
      value: web.httpApiUrl,
      description: 'Direct HTTP API endpoint (debugging only); end users reach it via WebAppUrl + /api/callers.',
    });
  }
}
