import { afterEach, describe, expect, it, vi } from "vitest";
import { query } from "../src/db";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Turso HTTP API URL", () => {
  it("converts a libsql database URL to HTTPS for pipeline requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            { type: "ok" },
            {
              type: "ok",
              response: {
                result: {
                  cols: [{ name: "value" }],
                  rows: [[{ type: "text", value: "ok" }]]
                }
              }
            },
            { type: "ok" }
          ]
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    await query(
      {
        MASTER_DB_URL: "libsql://lycra-hunterphinix.aws-ap-southeast-1.turso.io",
        MASTER_DB_TOKEN: "test-token"
      },
      { sql: "SELECT 'ok' AS value" }
    );

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://lycra-hunterphinix.aws-ap-southeast-1.turso.io/v2/pipeline"
    );
  });
});
