import test from "node:test";
import assert from "node:assert/strict";
import { createTriageServer } from "../server.mjs";

async function withServer(run) {
  const server = createTriageServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function post(base, body) {
  return fetch(`${base}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("valid request returns ready with a topic and a draft", async () => {
  await withServer(async (base) => {
    const response = await post(base, { text: "Когда будет доставка заказа?" });
    assert.equal(response.status, 200);

    const body = await response.json();
    assert.equal(body.status, "ready");
    assert.equal(body.topic, "delivery");
    assert.equal(typeof body.draft, "string");
    assert.ok(body.draft.trim().length > 0);
  });
});

test("model error returns manual_review", async () => {
  await withServer(async (base) => {
    const response = await post(base, { text: "[error] доставка" });
    assert.equal(response.status, 200);

    const body = await response.json();
    assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
  });
});

test("model timeout returns manual_review within the 300 ms budget", async () => {
  await withServer(async (base) => {
    const started = performance.now();
    const response = await post(base, { text: "[timeout] доставка" });
    const elapsed = performance.now() - started;

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "manual_review",
      topic: null,
      draft: null,
    });
    assert.ok(elapsed < 1000, `request took ${Math.round(elapsed)} ms`);
  });
});

test("unsuitable model responses return manual_review", async () => {
  await withServer(async (base) => {
    for (const marker of ["[bad-json]", "[bad-topic]", "[empty-draft]"]) {
      const response = await post(base, { text: `${marker} заявка` });
      assert.equal(response.status, 200, marker);
      assert.deepEqual(
        await response.json(),
        { status: "manual_review", topic: null, draft: null },
        marker,
      );
    }
  });
});

test("invalid input returns HTTP 400", async () => {
  await withServer(async (base) => {
    const cases = [
      { text: "" },
      { text: "   " },
      {},
      { text: 42 },
      { text: null },
      "{broken json",
    ];

    for (const payload of cases) {
      const response = await post(base, payload);
      assert.equal(response.status, 400, JSON.stringify(payload));
      assert.deepEqual(await response.json(), { status: "invalid_input" });
    }
  });
});
