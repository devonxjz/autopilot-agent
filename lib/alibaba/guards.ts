const secretNamePattern =
  /(access[_-]?key|secret|token|authorization|cookie|password|private[_-]?key)/i;
const archiveKeyPattern = /\.(zip|tar|tgz|tar\.gz|7z|rar)$/i;

export function assertSafeEvidenceObject(input: {
  key: string;
  contentType: string;
  body: string | Buffer;
}) {
  if (archiveKeyPattern.test(input.key)) {
    throw new Error("Evidence objects must not be unrestricted source archives.");
  }

  if (input.contentType !== "application/json") {
    throw new Error("Evidence objects must use application/json content type.");
  }

  const body =
    typeof input.body === "string" ? input.body : input.body.toString("utf8");

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error("Evidence object body must be JSON.");
  }

  assertNoSecretLikeFields(parsed);
}

function assertNoSecretLikeFields(value: unknown, path: string[] = []) {
  if (!value || typeof value !== "object") {
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      assertNoSecretLikeFields(entry, [...path, String(index)]),
    );
    return;
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (secretNamePattern.test(key) && nestedValue) {
      throw new Error(
        `Evidence object contains a secret-like field: ${[...path, key].join(".")}`,
      );
    }

    assertNoSecretLikeFields(nestedValue, [...path, key]);
  }
}
