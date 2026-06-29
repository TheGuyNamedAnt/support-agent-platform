import { loadProjectProfile } from './profile.js';
import { retrieveKnowledge } from './retrieval.js';
import { buildDeterministicRetrievalPlan } from './retrieval-plan.js';

interface RetrievalCase {
  name: string;
  complaint: string;
  expectIncludes?: string[];
  expectExcludes?: string[];
  expectFirstIncludes?: string;
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function referencesContain(references: string[], expected: string): boolean {
  return references.some((reference) => reference.includes(expected));
}

const cases: RetrievalCase[] = [
  {
    name: 'ios billing prefers iOS billing docs',
    complaint: 'iPhone App Store says active but ExampleApp will not apply my free days',
    expectFirstIncludes: 'customer/ios/billing-and-free-days.md',
    expectIncludes: [
      'customer/ios/billing-and-free-days.md',
      'product/ios/billing-free-days.md',
    ],
    expectExcludes: [
      'customer/android/',
      'product/android/',
    ],
  },
  {
    name: 'android billing prefers Android billing docs',
    complaint: 'Android Google Play subscription active but free days will not apply',
    expectFirstIncludes: 'customer/android/billing-and-free-days.md',
    expectIncludes: [
      'customer/android/billing-and-free-days.md',
      'product/android/billing-free-days.md',
    ],
    expectExcludes: [
      'customer/ios/',
      'product/ios/',
    ],
  },
  {
    name: 'ios support media excludes Android media docs',
    complaint: 'iPhone screen recording support upload failed',
    expectIncludes: [
      'customer/ios/support-requests-and-media.md',
      'product/ios/support-requests-media.md',
    ],
    expectExcludes: [
      'customer/android/',
      'product/android/',
    ],
  },
  {
    name: 'android notifications excludes iOS notification docs',
    complaint: 'Android FCM chat notification opened the wrong room',
    expectIncludes: [
      'customer/android/notifications-and-entry-points.md',
      'product/android/notifications-entry-points.md',
    ],
    expectExcludes: [
      'customer/ios/',
      'product/ios/',
    ],
  },
  {
    name: 'unknown platform stays shared-only',
    complaint: 'My task reminder did not fire',
    expectIncludes: [
      'customer/shared/tasks-and-ai.md',
      'product/shared/tasks-and-ai.md',
    ],
    expectExcludes: [
      'customer/ios/',
      'customer/android/',
      'product/ios/',
      'product/android/',
    ],
  },
];

async function main(): Promise<void> {
  const profile = await loadProjectProfile();
  const failures: string[] = [];

  for (const testCase of cases) {
    const result = await retrieveKnowledge(
      { complaint: testCase.complaint, inputSource: 'local_cli' },
      profile,
      8
    );
    const references = result.sources.map((source) => source.reference);

    try {
      if (testCase.expectFirstIncludes) {
        assert(
          references[0]?.includes(testCase.expectFirstIncludes) === true,
          `expected first reference to include ${testCase.expectFirstIncludes}; got ${references[0] ?? 'none'}`
        );
      }
      for (const expected of testCase.expectIncludes || []) {
        assert(referencesContain(references, expected), `missing expected reference containing ${expected}`);
      }
      for (const blocked of testCase.expectExcludes || []) {
        assert(!referencesContain(references, blocked), `unexpected reference containing ${blocked}`);
      }
      console.log(`PASS ${testCase.name}`);
    } catch (error) {
      failures.push(`${testCase.name}: ${error instanceof Error ? error.message : String(error)}\n${references.join('\n')}`);
      console.error(`FAIL ${testCase.name}`);
    }
  }

  const friendPlan = buildDeterministicRetrievalPlan(profile, {
    complaint: 'my friend leaderboard is wrong. my friend sees 20 minutes and i see 3 hours even after refresh',
    diagnosticReport: 'Platform: iOS 18.5. App Version: 1.4.2. Auth Status: authenticated. Friends count: 4.',
  });
  const friendResult = await retrieveKnowledge(
    {
      complaint: 'my friend leaderboard is wrong. my friend sees 20 minutes and i see 3 hours even after refresh',
      diagnosticReport: 'Platform: iOS 18.5. App Version: 1.4.2. Auth Status: authenticated. Friends count: 4.',
      inputSource: 'local_cli',
    },
    profile,
    { plan: friendPlan, limit: 4 }
  );
  const friendReferences = friendResult.sources.map((source) => source.reference);
  try {
    assert(friendReferences.some((reference) => reference.includes('known-bugs/active-known-bugs.md')), 'missing active known-bugs reference for friend leaderboard plan');
    console.log('PASS planned friend leaderboard retrieval includes known bugs');
  } catch (error) {
    failures.push(`planned friend leaderboard retrieval includes known bugs: ${error instanceof Error ? error.message : String(error)}\n${friendReferences.join('\n')}`);
    console.error('FAIL planned friend leaderboard retrieval includes known bugs');
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} retrieval test(s) failed:\n`);
    console.error(failures.join('\n\n'));
    process.exitCode = 1;
    return;
  }

  console.log(`\n${cases.length + 1} retrieval tests passed.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
