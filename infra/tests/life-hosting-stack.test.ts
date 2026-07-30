import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeEach, describe, expect, it } from 'vitest';

import type { InfraConfig } from '../src/config';
import { LifeHostingStack } from '../src/life-hosting-stack';

/**
 * A validated configuration, built directly rather than through `loadConfig`.
 * Stack tests are about what gets synthesized, not about environment parsing —
 * that is `config.test.ts`'s job, and coupling the two would make a config
 * regression fail here too, in a test whose name says nothing about config.
 */
function testConfig(): InfraConfig {
  return {
    domainName: 'example.com',
    subdomain: 'life',
    hostedZoneId: 'Z0123456789ABCDEFGHIJ',
    certificateArn:
      'arn:aws:acm:us-east-1:123456789012:certificate/11111111-2222-3333-4444-555555555555',
    awsAccountId: '123456789012',
    awsRegion: 'us-east-1',
    siteDomain: 'life.example.com',
    siteUrl: 'https://life.example.com',
  };
}

function synthesize(overrides: Partial<InfraConfig> = {}): Template {
  const config = { ...testConfig(), ...overrides };
  const app = new App();
  const stack = new LifeHostingStack(app, 'LifeHostingStack', {
    config,
    env: { account: config.awsAccountId, region: config.awsRegion },
  });
  return Template.fromStack(stack);
}

/** The `DistributionConfig` block of the stack's single distribution. */
function distributionConfig(template: Template): Record<string, unknown> {
  const distributions = template.findResources('AWS::CloudFront::Distribution');
  return Object.values(distributions)[0]?.['Properties']?.['DistributionConfig'] as Record<
    string,
    unknown
  >;
}

describe('LifeHostingStack — the content bucket', () => {
  let template: Template;

  beforeEach(() => {
    template = synthesize();
  });

  it('creates exactly one bucket', () => {
    template.resourceCountIs('AWS::S3::Bucket', 1);
  });

  it('blocks public access in all four dimensions', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  it('leaves versioning off, because the content is a reproducible build artifact', () => {
    const buckets = template.findResources('AWS::S3::Bucket');
    const bucket = Object.values(buckets)[0];

    expect(bucket?.['Properties']?.['VersioningConfiguration']).toBeUndefined();
  });

  it('encrypts objects at rest', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      BucketEncryption: Match.objectLike({
        ServerSideEncryptionConfiguration: Match.anyValue(),
      }),
    });
  });

  it('grants read access to CloudFront and to nothing else', () => {
    const policies = template.findResources('AWS::S3::BucketPolicy');
    const statements = Object.values(policies).flatMap(
      (policy) =>
        (policy['Properties']?.['PolicyDocument']?.['Statement'] ?? []) as Array<
          Record<string, unknown>
        >,
    );

    const readGrants = statements.filter(
      (statement) =>
        statement['Effect'] === 'Allow' &&
        JSON.stringify(statement['Action'] ?? '').includes('s3:GetObject'),
    );

    expect(readGrants).toHaveLength(1);
    expect(JSON.stringify(readGrants[0]?.['Principal'])).toContain('cloudfront.amazonaws.com');
  });

  it('never grants read access to a wildcard principal', () => {
    // The single most consequential mistake this stack could make. Asserting
    // that the CloudFront grant exists would not catch a second, public one.
    const policies = template.findResources('AWS::S3::BucketPolicy');
    const statements = Object.values(policies).flatMap(
      (policy) =>
        (policy['Properties']?.['PolicyDocument']?.['Statement'] ?? []) as Array<
          Record<string, unknown>
        >,
    );

    const publicAllows = statements.filter(
      (statement) => statement['Effect'] === 'Allow' && statement['Principal'] === '*',
    );

    expect(publicAllows).toHaveLength(0);
  });

  it('denies requests that are not over TLS', () => {
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: Match.objectLike({
              Bool: Match.objectLike({ 'aws:SecureTransport': 'false' }),
            }),
          }),
        ]),
      }),
    });
  });

  it('does not configure S3 website hosting, which would require public access', () => {
    const buckets = template.findResources('AWS::S3::Bucket');
    const bucket = Object.values(buckets)[0];

    expect(bucket?.['Properties']?.['WebsiteConfiguration']).toBeUndefined();
  });
});

describe('LifeHostingStack — the distribution', () => {
  let template: Template;

  beforeEach(() => {
    template = synthesize();
  });

  it('creates exactly one distribution', () => {
    template.resourceCountIs('AWS::CloudFront::Distribution', 1);
  });

  it('reaches the bucket through an Origin Access Control', () => {
    template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    template.hasResourceProperties('AWS::CloudFront::OriginAccessControl', {
      OriginAccessControlConfig: Match.objectLike({
        OriginAccessControlOriginType: 's3',
        SigningBehavior: 'always',
        SigningProtocol: 'sigv4',
      }),
    });
  });

  it('does not use the older Origin Access Identity', () => {
    // spec §5 requires OAC specifically. A stack that silently fell back to OAI
    // would still work, which is exactly why this needs asserting.
    template.resourceCountIs('AWS::CloudFront::CloudFrontOriginAccessIdentity', 0);
  });

  it('redirects HTTP to HTTPS', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultCacheBehavior: Match.objectLike({
          ViewerProtocolPolicy: 'redirect-to-https',
        }),
      }),
    });
  });

  it('serves index.html as the root object', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultRootObject: 'index.html',
      }),
    });
  });

  it('is enabled', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({ Enabled: true }),
    });
  });

  it('points its origin at the bucket', () => {
    const distributions = template.findResources('AWS::CloudFront::Distribution');
    const config = Object.values(distributions)[0]?.['Properties']?.[
      'DistributionConfig'
    ] as Record<string, unknown>;
    const origins = config['Origins'] as Array<Record<string, unknown>>;

    expect(origins).toHaveLength(1);
    // The regional domain name resolves via Fn::GetAtt against the bucket, so
    // the reference is what proves the wiring, not a literal string.
    expect(JSON.stringify(origins[0]?.['DomainName'])).toContain('RegionalDomainName');
  });

  it('leaves the origin access identity blank and sets an OAC id instead', () => {
    // CloudFront still emits an `S3OriginConfig` block under OAC; what marks the
    // origin as OAC-based is that `OriginAccessIdentity` is empty while
    // `OriginAccessControlId` is set. A non-empty identity here would mean the
    // origin silently fell back to OAI.
    const distributions = template.findResources('AWS::CloudFront::Distribution');
    const config = Object.values(distributions)[0]?.['Properties']?.[
      'DistributionConfig'
    ] as Record<string, unknown>;
    const origins = config['Origins'] as Array<Record<string, unknown>>;
    const s3OriginConfig = origins[0]?.['S3OriginConfig'] as Record<string, unknown> | undefined;

    expect(s3OriginConfig?.['OriginAccessIdentity']).toBe('');
    expect(origins[0]?.['OriginAccessControlId']).toBeDefined();
  });
});

describe('LifeHostingStack — the custom domain', () => {
  let template: Template;

  beforeEach(() => {
    template = synthesize();
  });

  it('serves the configured site domain as an alias', () => {
    expect(distributionConfig(template)['Aliases']).toEqual(['life.example.com']);
  });

  it('presents the imported certificate', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        ViewerCertificate: Match.objectLike({
          AcmCertificateArn:
            'arn:aws:acm:us-east-1:123456789012:certificate/11111111-2222-3333-4444-555555555555',
        }),
      }),
    });
  });

  it('imports the certificate rather than creating one', () => {
    // spec §4: the certificate is reused by ARN. Creating one here would also
    // "work", while quietly provisioning a second certificate that nobody
    // validated and CloudFront would reject until DNS validation completed.
    template.resourceCountIs('AWS::CertificateManager::Certificate', 0);
  });

  it('uses SNI rather than a dedicated IP, which bills hourly', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        ViewerCertificate: Match.objectLike({ SslSupportMethod: 'sni-only' }),
      }),
    });
  });

  it('refuses TLS below 1.2', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        ViewerCertificate: Match.objectLike({ MinimumProtocolVersion: 'TLSv1.2_2021' }),
      }),
    });
  });
});

describe('LifeHostingStack — DNS', () => {
  let template: Template;

  beforeEach(() => {
    template = synthesize();
  });

  it('creates an A and an AAAA alias record, and nothing else', () => {
    template.resourceCountIs('AWS::Route53::RecordSet', 2);

    const records = Object.values(template.findResources('AWS::Route53::RecordSet'));
    const types = records.map((record) => record['Properties']?.['Type']).sort();

    expect(types).toEqual(['A', 'AAAA']);
  });

  it('names the records after the configured site domain', () => {
    const records = Object.values(template.findResources('AWS::Route53::RecordSet'));

    for (const record of records) {
      expect(record['Properties']?.['Name']).toBe('life.example.com.');
    }
  });

  it('places the records in the configured hosted zone', () => {
    const records = Object.values(template.findResources('AWS::Route53::RecordSet'));

    for (const record of records) {
      expect(record['Properties']?.['HostedZoneId']).toBe('Z0123456789ABCDEFGHIJ');
    }
  });

  it('imports the hosted zone rather than creating one', () => {
    // Creating a zone would produce a second, authoritative-for-nothing zone
    // with different nameservers — the domain would silently never resolve.
    template.resourceCountIs('AWS::Route53::HostedZone', 0);
  });

  it('points both records at the distribution as aliases', () => {
    const records = Object.values(template.findResources('AWS::Route53::RecordSet'));

    for (const record of records) {
      const aliasTarget = record['Properties']?.['AliasTarget'] as Record<string, unknown>;

      expect(aliasTarget).toBeDefined();
      expect(JSON.stringify(aliasTarget['DNSName'])).toContain('DomainName');
      // Alias records carry no TTL — the alias target's own TTL governs.
      expect(record['Properties']?.['TTL']).toBeUndefined();
    }
  });
});

describe('LifeHostingStack — nothing is hardcoded', () => {
  it('derives the alias and the record name from configuration', () => {
    // spec §3: the public URL is never written literally in code. Synthesizing
    // against a different domain is what proves it, rather than trusting that
    // the first test's values came from config and not from a literal.
    const template = synthesize({
      subdomain: 'conway',
      domainName: 'other.test',
      siteDomain: 'conway.other.test',
      siteUrl: 'https://conway.other.test',
      hostedZoneId: 'ZZZZZZZZZZZZZZZZZZZZ',
    });

    expect(distributionConfig(template)['Aliases']).toEqual(['conway.other.test']);

    const records = Object.values(template.findResources('AWS::Route53::RecordSet'));
    for (const record of records) {
      expect(record['Properties']?.['Name']).toBe('conway.other.test.');
      expect(record['Properties']?.['HostedZoneId']).toBe('ZZZZZZZZZZZZZZZZZZZZ');
    }
  });

  it('presents whichever certificate ARN it is configured with', () => {
    const arn = 'arn:aws:acm:us-east-1:999999999999:certificate/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const template = synthesize({ certificateArn: arn });

    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        ViewerCertificate: Match.objectLike({ AcmCertificateArn: arn }),
      }),
    });
  });
});

describe('LifeHostingStack — cache behaviour', () => {
  let template: Template;

  beforeEach(() => {
    template = synthesize();
  });

  it('defines its own cache policy rather than using a managed one', () => {
    template.resourceCountIs('AWS::CloudFront::CachePolicy', 1);
  });

  it('caches nothing by default, so an object with no Cache-Control stays fresh', () => {
    // The failure this prevents: publishing an updated index.html that nobody
    // sees because CloudFront is still serving yesterday's copy. With a default
    // TTL of zero, forgetting to set a header degrades to "always revalidate"
    // rather than to "stale for a day".
    template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
      CachePolicyConfig: Match.objectLike({
        MinTTL: 0,
        DefaultTTL: 0,
      }),
    });
  });

  it('allows an object to be cached for up to a year when it asks to be', () => {
    template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
      CachePolicyConfig: Match.objectLike({
        MaxTTL: 31536000,
      }),
    });
  });

  it('negotiates compression', () => {
    template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
      CachePolicyConfig: Match.objectLike({
        ParametersInCacheKeyAndForwardedToOrigin: Match.objectLike({
          EnableAcceptEncodingGzip: true,
          EnableAcceptEncodingBrotli: true,
        }),
      }),
    });
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultCacheBehavior: Match.objectLike({ Compress: true }),
      }),
    });
  });

  it('keeps the cache key free of headers, cookies and query strings', () => {
    // A static site with no backend has nothing to vary on. Including any of
    // these would fragment the cache for no benefit.
    template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
      CachePolicyConfig: Match.objectLike({
        ParametersInCacheKeyAndForwardedToOrigin: Match.objectLike({
          HeadersConfig: Match.objectLike({ HeaderBehavior: 'none' }),
          CookiesConfig: Match.objectLike({ CookieBehavior: 'none' }),
          QueryStringsConfig: Match.objectLike({ QueryStringBehavior: 'none' }),
        }),
      }),
    });
  });

  it('wires the default behaviour to that policy, not to a managed policy id', () => {
    const cachePolicyId = distributionConfig(template)['DefaultCacheBehavior'] as Record<
      string,
      unknown
    >;

    // The AWS-managed CACHING_OPTIMIZED policy is a literal id. Ours is a Ref.
    expect(JSON.stringify(cachePolicyId['CachePolicyId'])).toContain('Ref');
    expect(cachePolicyId['CachePolicyId']).not.toBe('658327ea-f89d-4fab-a63d-7e88639e58f6');
  });

  it("defines a single behaviour, encoding no knowledge of the site's layout", () => {
    // spec §7: infra knows nothing about the frontend's build conventions. A
    // path-pattern behaviour such as `/_astro/*` or `*.html` would embed exactly
    // that knowledge here. Per-object `Cache-Control` headers set by the
    // publishing workflow are what differentiate asset lifetimes instead.
    expect(distributionConfig(template)['CacheBehaviors']).toBeUndefined();
  });
});

describe('LifeHostingStack — handoff outputs', () => {
  let template: Template;

  beforeEach(() => {
    template = synthesize();
  });

  it('publishes the bucket name for the workflow to upload to', () => {
    template.hasOutput('SiteBucketName', {
      Value: Match.objectLike({ Ref: Match.anyValue() }),
    });
  });

  it('publishes the distribution id for the workflow to invalidate', () => {
    template.hasOutput('SiteDistributionId', {
      Value: Match.objectLike({ Ref: Match.anyValue() }),
    });
  });

  it('publishes the site URL', () => {
    template.hasOutput('SiteUrl', { Value: 'https://life.example.com' });
  });

  it('derives the published URL from configuration', () => {
    const other = synthesize({
      subdomain: 'conway',
      domainName: 'other.test',
      siteDomain: 'conway.other.test',
      siteUrl: 'https://conway.other.test',
    });

    other.hasOutput('SiteUrl', { Value: 'https://conway.other.test' });
  });

  it('gives every output a description, since these are read by a human wiring up CI', () => {
    const outputs = template.toJSON()['Outputs'] as Record<string, Record<string, unknown>>;

    expect(Object.keys(outputs).sort()).toEqual([
      'SiteBucketName',
      'SiteDistributionId',
      'SiteUrl',
    ]);
    for (const output of Object.values(outputs)) {
      expect(output['Description']).toBeTruthy();
    }
  });
});

describe('LifeHostingStack — permanent boundaries', () => {
  let template: Template;

  beforeEach(() => {
    template = synthesize();
  });

  it('deploys no site content', () => {
    // spec §8 requires this assertion. Infra creates empty infrastructure; a
    // BucketDeployment appearing here would be a boundary violation, not a
    // feature. See infra/CLAUDE.md.
    template.resourceCountIs('Custom::CDKBucketDeployment', 0);
  });

  it('creates no compute resources', () => {
    // spec §2: no Lambda, no API Gateway, no containers. This also catches a
    // BucketDeployment sneaking in, since it ships its own Lambda.
    template.resourceCountIs('AWS::Lambda::Function', 0);
  });

  it('creates no publishing identity', () => {
    // spec §5.1: the credentials the publishing workflow uses are created by
    // hand, outside this stack. Keeping that true is what this asserts.
    template.resourceCountIs('AWS::IAM::Role', 0);
    template.resourceCountIs('AWS::IAM::User', 0);
    template.resourceCountIs('AWS::IAM::OIDCProvider', 0);
  });
});
