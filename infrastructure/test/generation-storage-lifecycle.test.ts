import * as cdk from "aws-cdk-lib/core";
import { Match, Template } from "aws-cdk-lib/assertions";
import { InfrastructureStack } from "../lib/infrastructure-stack";

function synthesizedTemplate(): Template {
  const app = new cdk.App();
  const stack = new InfrastructureStack(app, "LifecycleTestInfrastructureStack", {
    domainName: "example.com",
    env: { account: "111111111111", region: "us-east-1" },
    googleOAuthClientId: "test-google-client-id",
    googleOAuthClientSecret: "test-google-client-secret",
    hostedZoneId: "Z1111111111111",
    kolibriSubdomain: "kolibri",
  });
  return Template.fromStack(stack);
}

describe("generation storage lifecycle", () => {
  const template = synthesizedTemplate();

  it("expires noncurrent generation object versions after 30 days", () => {
    template.hasResourceProperties("AWS::S3::Bucket", {
      VersioningConfiguration: { Status: "Enabled" },
      LifecycleConfiguration: {
        Rules: [
          Match.objectEquals({
            Id: "expire-noncurrent-generation-versions",
            Status: "Enabled",
            NoncurrentVersionExpiration: { NoncurrentDays: 30 },
          }),
        ],
      },
    });
  });

  it("applies the lifecycle rule to exactly one bucket, the versioned generation bucket", () => {
    const withRule = template.findResources("AWS::S3::Bucket", {
      Properties: {
        LifecycleConfiguration: Match.objectLike({
          Rules: Match.arrayWith([
            Match.objectLike({ Id: "expire-noncurrent-generation-versions" }),
          ]),
        }),
      },
    });
    expect(Object.keys(withRule)).toHaveLength(1);
  });

  it("does not attach the rule to the frontend bucket", () => {
    const buckets = template.findResources("AWS::S3::Bucket");
    const frontend = Object.values(buckets).filter(
      (bucket) => bucket.Properties?.VersioningConfiguration === undefined,
    );
    expect(frontend).toHaveLength(1);
    expect(frontend[0].Properties?.LifecycleConfiguration).toBeUndefined();
  });
});
