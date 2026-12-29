// Links and phone numbers in what people wrote (lib/text-links.ts). Invented addresses and numbers only.
import test from "node:test";
import assert from "node:assert/strict";
import { linesOf, linkParts } from "../../lib/text-links.ts";

const links = (line) =>
  linkParts(line)
    .filter((p) => p.href)
    .map((p) => p.href);

test("an address becomes a link, without the sentence around it", () => {
  assert.deepEqual(linkParts("Menu: https://example.org/a?b=1, new"), [
    { text: "Menu: " },
    { text: "https://example.org/a?b=1", href: "https://example.org/a?b=1" },
    { text: ", new" },
  ]);
  assert.deepEqual(links("(see http://example.org/x)."), ["http://example.org/x"]);
  assert.deepEqual(links("https://example.org/Tower_(Lisbon) and https://example.org."), [
    "https://example.org/Tower_(Lisbon)",
    "https://example.org",
  ]);
  assert.deepEqual(links("看 https://example.org/a。很好"), ["https://example.org/a"]);
});

test("nothing but http, https and tel leads anywhere", () => {
  for (const line of [
    "javascript:alert(1)",
    "data:text/html,x",
    "ftp://example.org",
    "https://",
    "https://good.example@bad.example/",
    "<a href=x>",
  ])
    assert.deepEqual(links(line), [], line);
  assert.deepEqual(links('https://example.org/"onmouseover="x'), ["https://example.org/"]);
});

test("phone numbers, as people write them", () => {
  const numbers = {
    "Tel: +39 055 123 4567": "tel:+390551234567",
    "+351 21 555 01 23, ask for Ana": "tel:+351215550123",
    "+1 (415) 555-0123": "tel:+14155550123",
    "+44 (0)20 5550 1234": "tel:+442055501234",
    "+351 215550123 19:00": "tel:+351215550123",
    "+351 215550123 2 people": "tel:+351215550123",
    "Call 01 42 68 53 00.": "tel:0142685300",
    "0215550123": "tel:0215550123",
    "021 555 0123": "tel:0215550123",
    "(415) 555-0123": "tel:4155550123",
    "415-555-0123": "tel:4155550123",
  };
  for (const [line, href] of Object.entries(numbers)) assert.deepEqual(links(line), [href], line);
});

test("dates, hours, prices and references are no phone numbers", () => {
  for (const line of [
    "2027-04-13",
    "13.04.2027 20:30",
    "01.02.2027-05.02.2027",
    "10:00–18:00, 19:00–23:00",
    "0900-1200",
    "0900-1200 1400-1800",
    "€ 1.250,00 + 20",
    "38.71110, -9.13670",
    "Booking 1234567890123",
    "EX-0215550123",
    "room +12",
    "+38.71110, -9.13670",
    "+38.7111012 +9.1367045",
    "0930 1200 1430",
    "01/2027 1000",
    "Bus 100 200 3000",
  ])
    assert.deepEqual(links(line), [], line);
});

test("a very long address takes no longer than its length", () => {
  const start = performance.now();
  const [link] = links(`https://example.org/${")".repeat(200_000)}`);
  assert.equal(link, "https://example.org/");
  assert.ok(performance.now() - start < 1000);
});

test("put together again, the pieces are the line", () => {
  for (const line of ["a https://example.org/x). b +39 055 123 4567 2 c", "", "   ", "https://a@b", "+++ 021 555 0123"])
    assert.equal(
      linkParts(line)
        .map((p) => p.text)
        .join(""),
      line,
    );
});

test("lines: empty ones only make room", () => {
  assert.deepEqual(linesOf("\none\r\ntwo\n\n\n three \n"), [
    { line: "one", gap: false },
    { line: "two", gap: false },
    { line: "three", gap: true },
  ]);
  assert.deepEqual(linesOf(" \n "), []);
});
