#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { VanityStack } from '../lib/vanity-stack';

const app = new cdk.App();

// Instance alias must be globally unique and DNS-friendly. Override at deploy
// time with:  cdk deploy -c instanceAlias=my-unique-alias
const instanceAlias = app.node.tryGetContext('instanceAlias') ?? 'ttec-vanity-demo';

new VanityStack(app, 'VanityStack', {
  instanceAlias,
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
  description: 'TTEC vanity numbers: Lambda + DynamoDB + Amazon Connect instance, flow and association.',
});
