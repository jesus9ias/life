/**
 * Environment configuration for the Game of Life infrastructure (infra/spec.md §3).
 *
 * This is the ONLY module in the subproject that reads environment variables.
 * Stack code receives an already-validated `InfraConfig` and never touches
 * `process.env`, so there is exactly one place where a misconfiguration can
 * enter and exactly one place to test it.
 *
 * `loadConfig` takes the environment as an argument rather than reading
 * `process.env` internally. That is what lets the test suite run without a real
 * `.env` file on the machine (infra/spec.md §8).
 */

/** Environment variables that must be present and non-blank. */
export const REQUIRED_ENV_VARS = [
  'DOMAIN_NAME',
  'SUBDOMAIN',
  'HOSTED_ZONE_ID',
  'CERTIFICATE_ARN',
  'AWS_ACCOUNT_ID',
  'AWS_REGION',
] as const;

/**
 * Environment variables this module treats as optional.
 *
 * Empty, and that is not an oversight. `AWS_PROFILE` is documented in
 * `.env.example` but does not belong here: it is the AWS SDK's own variable,
 * consumed by the CDK CLI when it resolves credentials. This module describes
 * what the *stack* needs, and no synthesized resource depends on which profile
 * the deploy ran under (infra/spec.md §3).
 */
export const OPTIONAL_ENV_VARS = [] as const;

export type RequiredEnvVar = (typeof REQUIRED_ENV_VARS)[number];

/** A 12-digit AWS account id, no separators. */
const AWS_ACCOUNT_ID_PATTERN = /^\d{12}$/;

/** An ACM certificate ARN. */
const CERTIFICATE_ARN_PATTERN = /^arn:aws[a-z-]*:acm:[a-z0-9-]+:\d{12}:certificate\/.+$/;

/**
 * Raised when the environment cannot produce a usable configuration. Thrown
 * before any CDK construct is instantiated, so a misconfigured run fails with a
 * readable message instead of a half-built stack or an opaque CloudFormation
 * error at deploy time.
 */
export class ConfigValidationError extends Error {
  public override readonly name = 'ConfigValidationError';

  constructor(problems: readonly string[]) {
    super(
      [
        'Invalid infra configuration:',
        ...problems.map((problem) => `  - ${problem}`),
        '',
        'See infra/.env.example for the expected variables and their formats.',
      ].join('\n'),
    );
  }
}

export interface InfraConfig {
  /** Root domain already managed in Route53. */
  readonly domainName: string;
  /** Subdomain created for this project. */
  readonly subdomain: string;
  /** Route53 hosted zone ID for {@link domainName}. */
  readonly hostedZoneId: string;
  /** ARN of the pre-existing ACM certificate, imported rather than created. */
  readonly certificateArn: string;
  readonly awsAccountId: string;
  readonly awsRegion: string;

  /** Derived: `{subdomain}.{domainName}`. Never written literally in code. */
  readonly siteDomain: string;
  /** Derived: `https://{siteDomain}`. */
  readonly siteUrl: string;
}

/** Trimmed value, or undefined when absent, empty, or whitespace-only. */
function read(env: Readonly<Record<string, string | undefined>>, name: string): string | undefined {
  const trimmed = env[name]?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

/**
 * Validates the environment and builds the configuration.
 *
 * Every problem found is reported in a single error rather than one per run:
 * configuring this project should take one failed attempt to diagnose, not one
 * per missing variable.
 *
 * @param env the environment to read. Pass `process.env` in the CDK entrypoint;
 *            tests pass a plain object so they never depend on a real `.env`.
 * @throws {ConfigValidationError} if anything is missing or malformed.
 */
export function loadConfig(env: Readonly<Record<string, string | undefined>>): InfraConfig {
  const problems: string[] = [];
  const values = new Map<RequiredEnvVar, string>();

  for (const name of REQUIRED_ENV_VARS) {
    const value = read(env, name);
    if (value === undefined) {
      problems.push(`${name} is required but missing or empty.`);
    } else {
      values.set(name, value);
    }
  }

  // Format checks only run on values that are actually present, so a missing
  // variable is reported once as missing rather than twice.
  const checkFormat = (name: RequiredEnvVar, pattern: RegExp, expectation: string): void => {
    const value = values.get(name);
    if (value !== undefined && !pattern.test(value)) {
      problems.push(`${name} is malformed: expected ${expectation}, got "${value}".`);
    }
  };

  checkFormat(
    'AWS_ACCOUNT_ID',
    AWS_ACCOUNT_ID_PATTERN,
    'a 12-digit AWS account id with no separators',
  );
  checkFormat('CERTIFICATE_ARN', CERTIFICATE_ARN_PATTERN, 'an ACM certificate ARN');

  if (problems.length > 0) {
    throw new ConfigValidationError(problems);
  }

  // Safe: `problems` being empty means every required variable was recorded.
  const required = (name: RequiredEnvVar): string => values.get(name)!;

  const domainName = required('DOMAIN_NAME');
  const subdomain = required('SUBDOMAIN');
  const siteDomain = `${subdomain}.${domainName}`;

  return {
    domainName,
    subdomain,
    hostedZoneId: required('HOSTED_ZONE_ID'),
    certificateArn: required('CERTIFICATE_ARN'),
    awsAccountId: required('AWS_ACCOUNT_ID'),
    awsRegion: required('AWS_REGION'),
    siteDomain,
    siteUrl: `https://${siteDomain}`,
  };
}
