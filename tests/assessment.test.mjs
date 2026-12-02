import { strict as assert } from "node:assert";
import { test } from "node:test";
import sharp from "sharp";
import { assess, configuration, detectsReportedDanger } from "../lib/ai/assessment.ts";

const env = {
  MAINTSI_AI_API_KEY: "fixture-key",
  MAINTSI_AI_MODEL: "test-pinned-model",
  MAINTSI_AI_PROMPT_VERSION: "pilot-v1",
  MAINTSI_AI_PRIORITY_RULES: "Possible immediate danger requires urgent review.",
  MAINTSI_AI_DANGER_GROUPS: '[["wall socket","sparks"]]',
};
const config = configuration(env);
const fixturePhoto = await sharp({ create: { width: 24, height: 24, channels: 3, background: "gray" } }).jpeg().toBuffer();
const envelope = (text, model = config.model) => Response.json({
  status: "completed", model, output: [{ type: "message", content: [{ type: "output_text", text }] }],
});

const cases = [
  ["A · Normal", "The drawer handle broke, but the drawer still opens. There are no sharp edges.", {
    priority: "Normal", emergency_flag: false,
    explanation: "The student reports a broken handle, limited disruption because the drawer still opens, and no sharp edges.",
  }],
  ["B · Emergency", "Water is leaking beside a wall socket, and I can see sparks.", {
    priority: "Emergency", emergency_flag: true,
    explanation: "The student reports water near a wall socket and visible sparks. The blurry image does not confirm sparks.",
  }],
  ["C · Needs Review", "Something is not working, but I cannot explain what.", {
    priority: "Needs Review", emergency_flag: false,
    explanation: "The report does not identify the problem, and the image shows no identifiable defect.",
  }],
];

for (const [name, description, fixture] of cases) {
  test(`Provider contract fixture ${name}`, async () => {
    const result = await assess(config, description, fixturePhoto, async (url, options) => {
      assert.equal(url, "https://api.openai.com/v1/responses");
      assert.equal(options.headers.Authorization, "Bearer fixture-key");
      const payload = JSON.parse(options.body);
      assert.equal(payload.model, config.model);
      assert.equal(payload.store, false);
      assert.equal(payload.input[0].content[0].text, description);
      assert.equal(payload.input[0].content[1].image_url, `data:image/jpeg;base64,${fixturePhoto.toString("base64")}`);
      assert.equal(payload.text.format.strict, true);
      assert.match(payload.instructions, /distinguish what the student reports/);
      assert.ok(payload.instructions.includes(env.MAINTSI_AI_PRIORITY_RULES));
      return envelope(JSON.stringify(fixture));
    });
    assert.deepEqual(result, fixture);
  });
}

test("Independent flag can remain true with Needs Review", async () => {
  const value = { priority: "Needs Review", emergency_flag: true, explanation: "Possible danger was reported. The extent is unclear." };
  assert.deepEqual(await assess(config, cases[1][1], fixturePhoto, async () => envelope(JSON.stringify(value))), value);
  assert.equal(detectsReportedDanger(cases[1][1], config.dangerGroups), true);
  assert.equal(detectsReportedDanger(cases[0][1], config.dangerGroups), false);
});

test("Timeout, malformed JSON, unsupported priorities, image failure, and unavailability are errors", async () => {
  const run = (fetcher, signal) => assess(config, cases[0][1], fixturePhoto, fetcher, signal);
  const signal = AbortSignal.abort(new DOMException("Timeout", "TimeoutError"));
  await assert.rejects(run(async (_url, options) => { options.signal.throwIfAborted(); }, signal), { code: "provider_timeout" });
  await assert.rejects(run(async () => envelope("{broken")), { code: "invalid_json" });
  await assert.rejects(run(async () => envelope(JSON.stringify({ ...cases[0][2], priority: "Low" }))), { code: "invalid_classification" });
  await assert.rejects(run(async () => envelope(JSON.stringify({ ...cases[1][2], emergency_flag: false }))),
    { code: "invalid_classification", possibleDanger: true });
  await assert.rejects(run(async () => envelope(JSON.stringify(cases[1][2]), "wrong-model")),
    { code: "model_version_mismatch", possibleDanger: true });
  await assert.rejects(run(async () => new Response(null, { status: 503 })), { code: "provider_http_503" });
  await assert.rejects(run(async () => { throw new TypeError("fetch failed"); }), { code: "provider_unavailable" });
  await assert.rejects(run(async () => Response.json({ status: "incomplete" })), { code: "provider_incomplete" });
  await assert.rejects(assess(config, "", Buffer.alloc(0), async () => assert.fail("Must not call provider")),
    { code: "image_unavailable" });
});

test("Evaluation is the default and changed instructions require a fresh release fingerprint", () => {
  assert.equal(config.automatic, false);
  assert.equal(configuration({ ...env, MAINTSI_AI_MODE: "automatic" }).automatic, true);
  assert.notEqual(configuration({ ...env, MAINTSI_AI_PRIORITY_RULES: "Updated rules" }).fingerprint, config.fingerprint);
  assert.throws(() => configuration({ ...env, MAINTSI_AI_API_KEY: "" }), { code: "configuration_missing" });
});

test("NVIDIA Mistral Large 4 uses multimodal Chat Completions and validates the result", async () => {
  const nvidia = configuration({ ...env, MAINTSI_AI_PROVIDER: "nvidia", MAINTSI_AI_MODEL: "mistralai/mistral-large-4-1t-a52b" });
  const value = cases[1][2];
  const reply = content => Response.json({ model: nvidia.model, choices: [{ finish_reason: "stop", message: { content } }] });
  assert.deepEqual(await assess(nvidia, cases[1][1], fixturePhoto, async (url, options) => {
    assert.equal(url, "https://integrate.api.nvidia.com/v1/chat/completions");
    const body = JSON.parse(options.body);
    assert.equal(body.model, nvidia.model);
    assert.equal(body.messages[1].content[1].image_url.url, `data:image/jpeg;base64,${fixturePhoto.toString("base64")}`);
    assert.match(body.messages[0].content, /Output only a JSON object/);
    return reply(JSON.stringify(value));
  }), value);
  await assert.rejects(assess(nvidia, cases[1][1], fixturePhoto, async () => reply("invalid")), { code: "invalid_json" });
});

test('Provider diagnostics expose status categories without echoed secrets or input',async()=>{
 for(const status of [400,401,402,403,404,422,429,500,503]){
  await assert.rejects(assess(config,'private description',fixturePhoto,async()=>new Response('echo fixture-key private description',{status})),error=>{
   assert.equal(error.code,`provider_http_${status}`);assert.ok(error.diagnostic);
   assert.ok(!JSON.stringify(error).includes('fixture-key'));assert.ok(!JSON.stringify(error).includes('private description'));return true;
  });
 }
});
test('Strict outputs reject extra fields, blank explanations and non-Boolean flags',async()=>{
 for(const value of [{...cases[0][2],extra:true},{...cases[0][2],explanation:' '},{...cases[0][2],emergency_flag:'false'}]){
 await assert.rejects(assess(config,'fixture',fixturePhoto,async()=>envelope(JSON.stringify(value))),{code:'invalid_classification'});
 }
});

test('Gemini native multimodal contract, schema, credentials and fingerprint',async()=>{
 const gemini=configuration({...env,MAINTSI_AI_PROVIDER:'gemini',MAINTSI_AI_MODEL:'gemini-2.5-flash'});
 const value=cases[1][2];
 const reply=(overrides={})=>Response.json({modelVersion:gemini.model,candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(value)}]}}],...overrides});
 assert.notEqual(gemini.fingerprint,config.fingerprint);
 assert.equal(gemini.automatic,false);
 assert.deepEqual(await assess(gemini,cases[1][1],fixturePhoto,async(url,options)=>{
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(options.headers['x-goog-api-key'],'fixture-key');assert.equal(options.headers.Authorization,undefined);
  assert.ok(!url.includes('fixture-key'));
  const body=JSON.parse(options.body);
  assert.equal(body.contents[0].parts[0].text,cases[1][1]);
  assert.deepEqual(body.contents[0].parts[1].inlineData,{mimeType:'image/jpeg',data:fixturePhoto.toString('base64')});
  assert.match(body.systemInstruction.parts[0].text,/distinguish what the student reports/);
  assert.equal(body.generationConfig.responseMimeType,'application/json');
  assert.equal(body.generationConfig.responseJsonSchema.additionalProperties,false);
  assert.equal(body.generationConfig.thinkingConfig.thinkingBudget,0);
  return reply();
 }),value);
 await assert.rejects(assess(gemini,'fixture',fixturePhoto,async()=>reply({modelVersion:'changed-model'})),{code:'model_version_mismatch',possibleDanger:true});
 for(const response of [reply({promptFeedback:{blockReason:'SAFETY'}}),reply({candidates:[]}),reply({candidates:[{finishReason:'MAX_TOKENS'}]})]){
  await assert.rejects(assess(gemini,'fixture',fixturePhoto,async()=>response),{code:'provider_incomplete'});
 }
 for(const text of ['bad json',JSON.stringify({...value,emergency_flag:false}),JSON.stringify({...value,priority:'Low'})]){
  await assert.rejects(assess(gemini,'fixture',fixturePhoto,async()=>reply({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]})));
 }
 const uncertain={priority:'Needs Review',emergency_flag:true,explanation:'Reported danger; insufficient visual evidence.'};
 assert.deepEqual(await assess(gemini,'fixture',fixturePhoto,async()=>reply({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(uncertain)}]}}]})),uncertain);
 await assert.rejects(assess(gemini,'fixture',fixturePhoto,async()=>new Response(null,{status:429})),{code:'provider_http_429'});
});
test('Gemini rejects stale endpoints and mismatched model paths before sending a secret',()=>{
 for(const endpoint of ['https://integrate.api.nvidia.com/v1/chat/completions','https://generativelanguage.googleapis.com/v1beta/models/wrong:generateContent','https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=unsafe']){
 assert.throws(()=>configuration({...env,MAINTSI_AI_PROVIDER:'gemini',MAINTSI_AI_MODEL:'gemini-2.5-flash',MAINTSI_AI_ENDPOINT:endpoint}),{code:'configuration_invalid'});
 }
});

test('Gemini OpenAI-compatible endpoint uses matching image/schema payload and bearer header',async()=>{
 const c=configuration({...env,MAINTSI_AI_PROVIDER:'gemini',MAINTSI_AI_MODEL:'gemini-test-model',MAINTSI_AI_ENDPOINT:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'});
 const value=cases[1][2];
 assert.deepEqual(await assess(c,'reported sparks',fixturePhoto,async(u,i)=>{
  assert.equal(i.headers.Authorization,'Bearer fixture-key');assert.equal(i.headers['x-goog-api-key'],undefined);
  const b=JSON.parse(i.body);assert.equal(b.model,c.model);assert.equal(b.messages[1].content[1].image_url.url,`data:image/jpeg;base64,${fixturePhoto.toString('base64')}`);
  assert.equal(b.response_format.json_schema.strict,true);assert.equal(b.reasoning_effort,undefined);
  return Response.json({model:c.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
 }),value);
 await assert.rejects(assess(c,'fixture',fixturePhoto,async()=>Response.json({model:c.model,choices:[{finish_reason:'length'}]})),{code:'provider_incomplete'});
});
test('An explicitly pinned returned Gemini version changes the gate and preserves actual version',async()=>{
 const env2={...env,MAINTSI_AI_PROVIDER:'gemini',MAINTSI_AI_MODEL:'gemini-test-model'};
 const unpinned=configuration(env2),pinned=configuration({...env2,MAINTSI_AI_MODEL_VERSION:'gemini-test-model-001'});
 assert.notEqual(unpinned.fingerprint,pinned.fingerprint);
 const reply=()=>Response.json({modelVersion:'gemini-test-model-001',candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(cases[1][2])}]}}]});
 await assert.rejects(assess(unpinned,'fixture',fixturePhoto,reply),{code:'model_version_mismatch',observedModelVersion:'gemini-test-model-001',possibleDanger:true});
 assert.deepEqual(await assess(pinned,'fixture',fixturePhoto,reply),cases[1][2]);
});
test('Safe provider categories explain capacity and model rejection without echoing inputs',async()=>{
 for(const [message,reason] of [['fixture-key private report high demand','model_capacity_unavailable'],['no longer available','model_access_or_retirement'],['quota exceeded','quota_exhausted'],['invalid schema','schema_rejected']]){
 await assert.rejects(assess(config,'private report',fixturePhoto,async()=>Response.json({error:{status:'UNAVAILABLE',message}},{status:503})),e=>{
 assert.equal(e.providerStatus,'UNAVAILABLE');assert.equal(e.providerReason,reason);assert.ok(!JSON.stringify(e).includes('fixture-key'));assert.ok(!JSON.stringify(e).includes('private report'));return true;
 });
 }
});
