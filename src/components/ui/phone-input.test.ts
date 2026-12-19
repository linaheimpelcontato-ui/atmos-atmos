import { describe, expect, it } from "vitest";
import { parsePhone } from "./phone-input";

describe("parsePhone", () => {
  it.each([
    ["5561900000001", "+55", "61", "900000001"],
    ["+5561900000001", "+55", "61", "900000001"],
    ["556132000000", "+55", "61", "32000000"],
    ["61900000001", "+55", "61", "900000001"],
    ["55999990000", "+55", "55", "999990000"], // DDD 55 (RS) sem código do país
    ["+351912345678", "+351", "91", "2345678"],
  ])("separa %s", (value, countryCode, ddd, number) => {
    expect(parsePhone(value)).toEqual({ countryCode, ddd, number });
  });
});
