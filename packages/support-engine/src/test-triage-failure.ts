import assert from 'assert/strict';

import { triageComplaint } from './triage-agent.js';

async function main(): Promise<void> {
  const previous = {
    baseUrl: process.env.TRIAGE_LLM_BASE_URL,
    apiKey: process.env.TRIAGE_LLM_API_KEY,
    model: process.env.TRIAGE_LLM_MODEL,
    retrievalMode: process.env.TRIAGE_RETRIEVAL_MODE,
  };

  process.env.TRIAGE_LLM_BASE_URL = 'http://127.0.0.1:1';
  process.env.TRIAGE_LLM_API_KEY = 'failure-test-key';
  process.env.TRIAGE_LLM_MODEL = 'failure-test-model';
  process.env.TRIAGE_RETRIEVAL_MODE = 'deterministic';

  try {
    const result = await triageComplaint({
      complaint: 'Blocking stopped working and support should not guess if the model is down.',
      diagnosticReport: 'Platform: Android 15. App Version: 1.4.2.',
      inputSource: 'eval_runner',
    });

    assert.equal(result.providerMetadata.provider, 'system_fallback');
    assert.equal(result.report.title, 'Support triage system failure');
    assert.equal(result.report.escalation_required, true);
    assert.equal(result.report.escalation_target, 'operator');
    assert.equal(result.report.suggested_internal_priority, 'p1');
    assert.equal(result.report.allowed_action_class, 'read_only');
    assert.equal(result.report.reply_delivery_mode, 'blocked');
    assert.equal(result.report.customer_reply_allowed, false);
    assert.match(result.report.escalation_reason, /Support system failure/i);
  } finally {
    if (previous.baseUrl === undefined) delete process.env.TRIAGE_LLM_BASE_URL;
    else process.env.TRIAGE_LLM_BASE_URL = previous.baseUrl;
    if (previous.apiKey === undefined) delete process.env.TRIAGE_LLM_API_KEY;
    else process.env.TRIAGE_LLM_API_KEY = previous.apiKey;
    if (previous.model === undefined) delete process.env.TRIAGE_LLM_MODEL;
    else process.env.TRIAGE_LLM_MODEL = previous.model;
    if (previous.retrievalMode === undefined) delete process.env.TRIAGE_RETRIEVAL_MODE;
    else process.env.TRIAGE_RETRIEVAL_MODE = previous.retrievalMode;
  }

  console.log('triage failure fallback tests passed');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
