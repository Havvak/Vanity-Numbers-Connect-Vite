import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { VanityStack } from '../lib/vanity-stack';

// The stack's WebApp construct stages `web/dist` via Source.asset, which CDK
// reads at synth time — so the directory must exist for this test to synth.
// `web/dist` is a build artifact (gitignored), absent on a fresh clone, so we
// ensure a minimal placeholder if it isn't there. A real `npm --prefix web run
// build` overwrites it; we never clobber an existing build.
function ensureWebDist(): void {
  const dist = path.join(__dirname, '../../web/dist');
  const index = path.join(dist, 'index.html');
  if (!fs.existsSync(index)) {
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(index, '<!doctype html><title>placeholder</title>');
  }
}

function synth(): Template {
  ensureWebDist();
  const app = new cdk.App();
  const stack = new VanityStack(app, 'TestStack', {
    instanceAlias: 'test-alias',
    env: { account: '111122223333', region: 'us-east-1' },
  });
  return Template.fromStack(stack);
}

describe('VanityStack', () => {
  const template = synth();

  it('creates an on-demand DynamoDB table with the byRecency GSI', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [{ AttributeName: 'callerNumber', KeyType: 'HASH' }],
      GlobalSecondaryIndexes: Match.arrayWith([
        Match.objectLike({ IndexName: 'byRecency' }),
      ]),
    });
  });

  it('creates the Lambda with the table name in its environment', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs20.x',
      Handler: 'index.handler',
      Environment: { Variables: Match.objectLike({ TABLE_NAME: Match.anyValue() }) },
    });
  });

  it('creates a Connect instance, contact flow and Lambda association', () => {
    template.resourceCountIs('AWS::Connect::Instance', 1);
    template.resourceCountIs('AWS::Connect::ContactFlow', 1);
    template.hasResourceProperties('AWS::Connect::IntegrationAssociation', {
      IntegrationType: 'LAMBDA_FUNCTION',
    });
  });

  it('grants Connect permission to invoke the Lambda', () => {
    template.hasResourceProperties('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunction',
      Principal: 'connect.amazonaws.com',
    });
  });

  it('injects the resolved Lambda ARN into the flow (no placeholder left)', () => {
    const flows = template.findResources('AWS::Connect::ContactFlow');
    const content = JSON.stringify(Object.values(flows)[0].Properties.Content);
    expect(content).not.toContain('__VANITY_LAMBDA_ARN__');
  });

  describe('WebApp', () => {
    it('creates a fully-locked-down private S3 bucket for the SPA', () => {
      template.hasResourceProperties('AWS::S3::Bucket', {
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
      });
    });

    it('creates a CloudFront distribution with an /api/* behavior and SPA root', () => {
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: Match.objectLike({
          DefaultRootObject: 'index.html',
          DefaultCacheBehavior: Match.anyValue(),
          CacheBehaviors: Match.arrayWith([
            Match.objectLike({ PathPattern: '/api/*' }),
          ]),
        }),
      });
    });

    it('routes GET /api/callers on the HTTP API', () => {
      template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
        RouteKey: 'GET /api/callers',
      });
    });

    it('creates the read Lambda with TABLE_NAME and GSI_NAME in its environment', () => {
      template.hasResourceProperties('AWS::Lambda::Function', {
        Runtime: 'nodejs20.x',
        Environment: {
          Variables: Match.objectLike({
            TABLE_NAME: Match.anyValue(),
            GSI_NAME: 'byRecency',
          }),
        },
      });
    });

    it('grants the read Lambda ONLY dynamodb:Query (least privilege, no Scan/GetItem)', () => {
      // The single Query statement is scoped to the table + its indexes and grants
      // exactly dynamodb:Query — assert the action is that string alone, so a
      // regression to grantReadData (which adds Scan/GetItem/BatchGet) fails here.
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({ Action: 'dynamodb:Query' }),
          ]),
        },
      });
      // No policy in the stack should grant dynamodb:Scan.
      const policies = template.findResources('AWS::IAM::Policy');
      const allActions = JSON.stringify(Object.values(policies));
      expect(allActions).not.toContain('dynamodb:Scan');
    });
  });
});
