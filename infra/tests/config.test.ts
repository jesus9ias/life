import { describe, expect, it } from 'vitest';

import {
  ConfigValidationError,
  OPTIONAL_ENV_VARS,
  REQUIRED_ENV_VARS,
  loadConfig,
} from '../src/config';

/**
 * A complete, valid environment. Every test starts from this and removes or
 * corrupts exactly one thing, so a failure points at a single cause.
 *
 * Note this is a plain object, never `process.env` and never a real `.env`:
 * the suite must pass identically on a machine that has no `.env` at all
 * (infra/spec.md §8).
 */
function completeEnv(): Record<string, string> {
  return {
    DOMAIN_NAME: 'example.com',
    SUBDOMAIN: 'life',
    HOSTED_ZONE_ID: 'Z0123456789ABCDEFGHIJ',
    CERTIFICATE_ARN:
      'arn:aws:acm:us-east-1:123456789012:certificate/11111111-2222-3333-4444-555555555555',
    AWS_ACCOUNT_ID: '123456789012',
    AWS_REGION: 'us-east-1',
  };
}

describe('loadConfig — reading values', () => {
  it('returns every configured value from a complete environment', () => {
    const config = loadConfig(completeEnv());

    expect(config).toMatchObject({
      domainName: 'example.com',
      subdomain: 'life',
      hostedZoneId: 'Z0123456789ABCDEFGHIJ',
      certificateArn:
        'arn:aws:acm:us-east-1:123456789012:certificate/11111111-2222-3333-4444-555555555555',
      awsAccountId: '123456789012',
      awsRegion: 'us-east-1',
    });
  });

  it('derives the site domain and URL rather than requiring them as input', () => {
    const config = loadConfig(completeEnv());

    expect(config.siteDomain).toBe('life.example.com');
    expect(config.siteUrl).toBe('https://life.example.com');
  });

  it('trims surrounding whitespace from values', () => {
    const config = loadConfig({ ...completeEnv(), SUBDOMAIN: '  life  ' });

    expect(config.subdomain).toBe('life');
    expect(config.siteUrl).toBe('https://life.example.com');
  });

  it('reads only the environment it is given, never process.env', () => {
    // If loadConfig fell back to process.env for anything, this fully-populated
    // object would not be enough to notice. So we prove the opposite direction:
    // a value set in the real process environment must not leak into the result.
    const sentinel = 'leaked-from-process-env.invalid';
    const previous = process.env['DOMAIN_NAME'];
    process.env['DOMAIN_NAME'] = sentinel;

    try {
      const config = loadConfig(completeEnv());
      expect(config.domainName).toBe('example.com');
      expect(config.domainName).not.toBe(sentinel);
    } finally {
      if (previous === undefined) delete process.env['DOMAIN_NAME'];
      else process.env['DOMAIN_NAME'] = previous;
    }
  });

  it('carries no publishing credentials', () => {
    // The workflow authenticates with IAM access keys created by hand, outside
    // this stack (infra/spec.md §5.1), so nothing about GitHub reaches the CDK
    // app at all.
    const config = loadConfig(completeEnv());

    expect(Object.keys(config).some((key) => key.toLowerCase().includes('github'))).toBe(false);
    expect(OPTIONAL_ENV_VARS).toEqual([]);
  });
});

describe('loadConfig — fail-fast on missing required variables', () => {
  it('declares the full set of required variables', () => {
    expect(REQUIRED_ENV_VARS).toEqual([
      'DOMAIN_NAME',
      'SUBDOMAIN',
      'HOSTED_ZONE_ID',
      'CERTIFICATE_ARN',
      'AWS_ACCOUNT_ID',
      'AWS_REGION',
    ]);
  });

  it.each(REQUIRED_ENV_VARS)('throws naming %s when it is absent', (name) => {
    const env = completeEnv();
    delete env[name];

    expect(() => loadConfig(env)).toThrow(ConfigValidationError);
    expect(() => loadConfig(env)).toThrow(new RegExp(name));
  });

  it.each(REQUIRED_ENV_VARS)('throws naming %s when it is empty', (name) => {
    const env = { ...completeEnv(), [name]: '' };

    expect(() => loadConfig(env)).toThrow(ConfigValidationError);
    expect(() => loadConfig(env)).toThrow(new RegExp(name));
  });

  it.each(REQUIRED_ENV_VARS)('throws naming %s when it is only whitespace', (name) => {
    const env = { ...completeEnv(), [name]: '   ' };

    expect(() => loadConfig(env)).toThrow(ConfigValidationError);
    expect(() => loadConfig(env)).toThrow(new RegExp(name));
  });

  it('names every missing variable at once, not just the first', () => {
    const env = completeEnv();
    delete env['HOSTED_ZONE_ID'];
    delete env['CERTIFICATE_ARN'];
    delete env['AWS_REGION'];

    // Reporting one variable per run turns configuring this project into three
    // failed runs instead of one.
    expect(() => loadConfig(env)).toThrow(/HOSTED_ZONE_ID/);
    expect(() => loadConfig(env)).toThrow(/CERTIFICATE_ARN/);
    expect(() => loadConfig(env)).toThrow(/AWS_REGION/);
  });

  it('does not name variables that are present', () => {
    const env = completeEnv();
    delete env['SUBDOMAIN'];

    expect(() => loadConfig(env)).not.toThrow(/DOMAIN_NAME/);
  });
});

describe('loadConfig — format validation', () => {
  it.each([
    ['too short', '12345'],
    ['too long', '1234567890123'],
    ['non-numeric', '12345678901a'],
    ['hyphenated', '1234-5678-9012'],
  ])('rejects an AWS account id that is %s', (_case, value) => {
    const env = { ...completeEnv(), AWS_ACCOUNT_ID: value };

    expect(() => loadConfig(env)).toThrow(ConfigValidationError);
    expect(() => loadConfig(env)).toThrow(/AWS_ACCOUNT_ID/);
  });

  it.each([
    ['not an ARN at all', 'certificate-id'],
    ['an ARN for another service', 'arn:aws:s3:::some-bucket'],
  ])('rejects a certificate ARN that is %s', (_case, value) => {
    const env = { ...completeEnv(), CERTIFICATE_ARN: value };

    expect(() => loadConfig(env)).toThrow(ConfigValidationError);
    expect(() => loadConfig(env)).toThrow(/CERTIFICATE_ARN/);
  });
});

describe('ConfigValidationError', () => {
  it('is thrown as a distinguishable error type, not a bare Error', () => {
    const env = completeEnv();
    delete env['DOMAIN_NAME'];

    // The CDK entrypoint catches this specifically to print a clean message
    // instead of a stack trace, so the type has to be identifiable.
    expect(() => loadConfig(env)).toThrow(ConfigValidationError);

    try {
      loadConfig(env);
      expect.unreachable('loadConfig should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError);
      expect((error as Error).name).toBe('ConfigValidationError');
    }
  });
});
