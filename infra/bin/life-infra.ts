#!/usr/bin/env node
/**
 * CDK app entrypoint.
 *
 * Configuration is validated before any construct is instantiated, so a
 * misconfigured run fails with a readable message rather than a half-built
 * stack or an opaque CloudFormation error at deploy time.
 */
import { App } from 'aws-cdk-lib';

import { ConfigValidationError, loadConfig } from '../src/config';
import { LifeHostingStack } from '../src/life-hosting-stack';

/**
 * The `Life` prefix is deliberate: it keeps this stack from colliding with
 * stacks belonging to other projects in the same AWS account and region
 * (infra/spec.md §4).
 */
const STACK_ID = 'LifeHostingStack';

function main(): void {
  const config = loadConfig(process.env);

  const app = new App();

  new LifeHostingStack(app, STACK_ID, {
    config,
    env: { account: config.awsAccountId, region: config.awsRegion },
    description: `Static hosting for ${config.siteDomain}`,
  });

  app.synth();
}

try {
  main();
} catch (error) {
  if (error instanceof ConfigValidationError) {
    // A configuration problem is the developer's to fix, not a bug to debug —
    // print the message alone, without a stack trace burying it.
    console.error(`\n${error.message}\n`);
    process.exitCode = 1;
  } else {
    throw error;
  }
}
