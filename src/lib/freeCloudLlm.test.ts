import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FREE_CLOUD_MODELS,
  buildFreeCloudToolInstruction,
  callFreeCloudLlm,
  getFreeCloudModelById,
  parseFreeCloudResponseText,
} from "./freeCloudLlm";

describe("Free Cloud LLM Provider & Parser", () => {
  it("resolves built-in free cloud LLM models by ID and upstream model", () => {
    assert.ok(FREE_CLOUD_MODELS.length >= 5);
    const qwen = getFreeCloudModelById("free-cloud-qwen-coder");
    assert.equal(qwen.id, "free-cloud-qwen-coder");
    assert.equal(qwen.upstreamModel, "qwen-coder");

    const byUpstream = getFreeCloudModelById("llama");
    assert.equal(byUpstream.id, "free-cloud-llama");

    const fallback = getFreeCloudModelById("unknown-model");
    assert.equal(fallback.id, "free-cloud-openai");
  });

  it("extracts JSON tool action blocks and cleans the assistant response text", () => {
    const raw = `Přepínám pohled do stereoskopického VR režimu L|R.\n\`\`\`json\n{"actions":[{"name":"switch_view_mode","args":{"mode":"stereo"}}]}\n\`\`\``;
    const parsed = parseFreeCloudResponseText(raw);
    assert.equal(parsed.cleanText, "Přepínám pohled do stereoskopického VR režimu L|R.");
    assert.equal(parsed.actions.length, 1);
    assert.equal(parsed.actions[0].type, "switch_view_mode");
    if (parsed.actions[0].type === "switch_view_mode") {
      assert.equal(parsed.actions[0].mode, "stereo");
    }
  });

  it("supplements cockpit tool actions deterministically when the user gives a direct cockpit command", () => {
    const raw = "Jistě, spouštím příkaz git status v terminálu.";
    const parsed = parseFreeCloudResponseText(raw, "spusť v terminálu git status");
    assert.equal(parsed.cleanText, "Jistě, spouštím příkaz git status v terminálu.");
    assert.ok(parsed.actions.length >= 1);
    assert.equal(parsed.actions[0].type, "run_terminal_command");
  });

  it("calls the OpenAI-compatible Free Cloud endpoint and parses response + actions", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const mockFetch: typeof fetch = async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  'Otevírám panel terminálu W09.\n```json\n{"actions":[{"name":"control_panel","args":{"panelId":"W09","operation":"focus"}}]}\n```',
              },
            },
          ],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      );
    };

    const result = await callFreeCloudLlm({
      modelId: "free-cloud-qwen-coder",
      systemInstruction: "Jsi Vega.",
      messages: [{ role: "user", text: "Zobraz terminál" }],
      tools: [{ name: "control_panel", description: "Ovládá panely W01-W11" }],
      fetchImpl: mockFetch,
    });

    assert.ok(capturedBody);
    assert.equal((capturedBody as { model?: string }).model, "qwen-coder");
    assert.equal(result.modelId, "free-cloud-qwen-coder");
    assert.equal(result.text, "Otevírám panel terminálu W09.");
    assert.equal(result.actions.length, 1);
    assert.equal(result.actions[0].type, "focus_panel");
    assert.ok(buildFreeCloudToolInstruction([{ name: "test", description: "desc" }]).includes("test"));
  });
});
