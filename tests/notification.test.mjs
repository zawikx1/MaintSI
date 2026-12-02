import { test } from "node:test";
import assert from "node:assert/strict";
import { sendNotification } from "../lib/emergency/email.ts";

const message = { channel: "email", destination: "gm@example.test", subject: "Emergency", text: "Protected link", key: "stable-key" };
const env = { MAINTSI_NOTIFICATION_MODE: "resend", MAINTSI_EMAIL_FROM: "sender@example.test", RESEND_API_KEY: "fixture" };

test("Resend adapter preserves the idempotency key and distinguishes acceptance from delivery", async () => {
  const mock = async (url, options) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(options.headers["Idempotency-Key"], "maintsi-emergency/stable-key");
    assert.deepEqual(JSON.parse(options.body).to, ["gm@example.test"]);
    return Response.json({ id: "message-id" });
  };
  for (let i=0;i<2;i++) assert.deepEqual(await sendNotification(message,env,mock,true),{status:"accepted",id:"message-id"});
});

test("Sandbox, missing channel, provider rejection and timeout are never delivery", async () => {
  const never = async () => assert.fail("unexpected network call");
  assert.deepEqual(await sendNotification(message,{ MAINTSI_NOTIFICATION_MODE:"sandbox" },never),{status:"sandbox"});
  assert.equal((await sendNotification({...message,channel:"sms"},env,never)).code,"unsupported_channel");
  assert.equal((await sendNotification(message,{},never)).code,"provider_not_configured");
  assert.equal((await sendNotification(message,env,async()=>new Response(null,{status:503}),true)).code,"provider_http_503");
  assert.equal((await sendNotification(message,env,async()=>{ throw new DOMException("Timed out","TimeoutError"); },true)).code,"provider_outcome_unknown");
});

test("External email is blocked before dispatch without approval", async () => {
  const result=await sendNotification(message,env,async()=>assert.fail("No approved send"));
  assert.deepEqual(result,{status:"configuration_failed",code:"human_approval_required"});
});
