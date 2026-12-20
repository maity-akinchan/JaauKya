import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WEB_SRC = path.resolve(__dirname, "..");

function collectSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === "__tests__" || entry.name === "fonts") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
      files.push(full);
    }
  }
  return files;
}

/**
 * Strips allowed internal protocol constants (Cognito IDP endpoint URL, X-Amz-Target,
 * env var keys, and shared schema enum comparisons) before checking for accidental AWS copy.
 */
function stripAllowedProtocolConstants(source: string): string {
  return source
    .replace(/https:\/\/cognito-idp\.\$\{region\}\.amazonaws\.com\//g, "")
    .replace(/AWSCognitoIdentityProviderService\.[A-Za-z]+/g, "")
    .replace(/NEXT_PUBLIC_COGNITO_CLIENT_ID/g, "")
    .replace(/NEXT_PUBLIC_AWS_REGION/g, "")
    .replace(/signInCognito|signUpCognito|confirmSignUpCognito|CognitoSession/g, "")
    .replace(/"cognito:(?:username|groups)"/g, "")
    .replace(/analysis\.modelSource === "bedrock"/g, "")
    .replace(/spot\.source === "amazon-location"/g, "")
    .replace(/requestTranscribePresignedUrl|@\/lib\/transcribe/g, "");
}

describe("Web R1 consumer polish & liability checks", () => {
  const sourceFiles = collectSourceFiles(WEB_SRC);

  it("discovers web/src files to inspect", () => {
    expect(sourceFiles.length).toBeGreaterThanOrEqual(8);
  });

  it("contains zero AWS infrastructure strings in consumer UI and copy", () => {
    const forbidden = [
      /\bAWS\b/i,
      /\bAmazon\b/i,
      /\bCognito\b/i,
      /\bBedrock\b/i,
      /\bTranscribe\b/i,
      /\bComprehend\b/i,
      /\bDynamoDB\b/i,
      /\bEventBridge\b/i,
      /\bLocation Service\b/i,
      /local\.properties/i,
      /cdk deploy/i,
      /AWS Sync/i,
      /AWS Connected/i,
    ];

    for (const file of sourceFiles) {
      const raw = fs.readFileSync(file, "utf8");
      // errors.ts defines a regex guard specifically to strip technical terms if returned unexpectedly
      const sanitized =
        file.endsWith(path.join("lib", "errors.ts"))
          ? raw.replace(/const TECHNICAL_PATTERN =[\s\S]*?;/, "")
          : stripAllowedProtocolConstants(raw);

      for (const pattern of forbidden) {
        const match = sanitized.match(pattern);
        expect(
          match,
          `Found forbidden term "${match?.[0]}" in ${path.relative(WEB_SRC, file)}`
        ).toBeNull();
      }
    }
  });

  it("contains zero weather forecasts, temperatures, or safety score guarantees", () => {
    const unsafePatterns = [
      /\bweather forecast\b/i,
      /\brain forecast\b/i,
      /\bsnow forecast\b/i,
      /\btemperature will be\b/i,
      /\d+\s?°\s?[cf]\b/i,
      /\bsafety score\b/i,
      /\b100%\s*safe\b/i,
      /\bguaranteed safe\b/i,
    ];

    for (const file of sourceFiles) {
      const raw = fs.readFileSync(file, "utf8");
      for (const pattern of unsafePatterns) {
        const match = raw.match(pattern);
        expect(
          match,
          `Found unsafe claim "${match?.[0]}" in ${path.relative(WEB_SRC, file)}`
        ).toBeNull();
      }
    }
  });
});
