import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  setDoc,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import { createEnv, firestoreOf } from './env.js';
import { FIELD_CASES, META_CASES } from './field-cases.js';
import { SAMPLES, type Doc } from './samples.js';

// Field by field: every required field, every optional field, and the limits of each field, for
// every synced collection (spec 12.3, 17). `firestore.rules.test.ts` holds the access rules and
// the cases that are specific to one record.

let env: RulesTestEnvironment;

beforeAll(async () => {
  setLogLevel('error');
  env = await createEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
});

const asAlice = (): Firestore => firestoreOf(env.authenticatedContext('alice'));
const signedOut = (): Firestore => firestoreOf(env.unauthenticatedContext());

const without = (data: Doc, names: readonly string[]): Doc =>
  Object.fromEntries(Object.entries(data).filter(([key]) => !names.includes(key)));

describe('every collection has field cases', () => {
  it('has cases for exactly the collections that have samples', () => {
    expect(Object.keys(FIELD_CASES).sort()).toEqual(Object.keys(SAMPLES).sort());
  });
});

for (const [name, sample] of Object.entries(SAMPLES)) {
  const cases = FIELD_CASES[name];
  const path = `users/alice/${sample.path(sample.id)}`;

  describe(`users/{uid}/${name}: fields`, () => {
    for (const field of cases?.required ?? []) {
      it(`refuses a record with no ${field}`, async () => {
        await assertFails(setDoc(doc(asAlice(), path), without(sample.make(), [field])));
      });
    }

    it('accepts a record that leaves out every optional field', async () => {
      await assertSucceeds(
        setDoc(doc(asAlice(), path), without(sample.make(), cases?.optional ?? [])),
      );
    });

    for (const [what, patch] of cases?.invalid ?? []) {
      it(`refuses ${what}`, async () => {
        await assertFails(setDoc(doc(asAlice(), path), { ...sample.make(), ...patch }));
      });
    }

    for (const [what, patch] of cases?.valid ?? []) {
      it(`accepts ${what}`, async () => {
        await assertSucceeds(setDoc(doc(asAlice(), path), { ...sample.make(), ...patch }));
      });
    }

    for (const [what, patch] of META_CASES.invalid) {
      it(`refuses ${what}`, async () => {
        await assertFails(setDoc(doc(asAlice(), path), { ...sample.make(), ...patch }));
      });
    }

    for (const [what, patch] of META_CASES.valid) {
      it(`accepts ${what}`, async () => {
        await assertSucceeds(setDoc(doc(asAlice(), path), { ...sample.make(), ...patch }));
      });
    }
  });
}

describe('users/{uid}: limits', () => {
  const userPath = 'users/alice';
  const text = (length: number): string => 'x'.repeat(length);

  it('accepts the smallest document, and each field at its limit', async () => {
    await assertSucceeds(setDoc(doc(asAlice(), userPath), { schemaVersion: 1 }));
    await assertSucceeds(setDoc(doc(asAlice(), userPath), { schemaVersion: 1000 }));
    await assertSucceeds(
      setDoc(doc(asAlice(), userPath), {
        schemaVersion: 1,
        createdAt: text(40),
        lastSeenAt: text(40),
      }),
    );
  });

  it('refuses a schema version out of range or not whole', async () => {
    for (const schemaVersion of [0, 1001, 1.5]) {
      await assertFails(setDoc(doc(asAlice(), userPath), { schemaVersion }));
    }
  });

  it('refuses times over 40 characters or not text', async () => {
    await assertFails(setDoc(doc(asAlice(), userPath), { schemaVersion: 1, createdAt: text(41) }));
    await assertFails(setDoc(doc(asAlice(), userPath), { schemaVersion: 1, lastSeenAt: text(41) }));
    await assertFails(setDoc(doc(asAlice(), userPath), { schemaVersion: 1, createdAt: 5 }));
    await assertFails(setDoc(doc(asAlice(), userPath), { schemaVersion: 1, lastSeenAt: 5 }));
  });
});

describe('server-managed data: lists and first writes', () => {
  it('lets anyone list a public collection', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(firestoreOf(context), 'reference/mosques-SG'), { version: 1 });
    });
    await assertSucceeds(getDocs(collection(signedOut(), 'reference')));
    await assertSucceeds(getDocs(collection(asAlice(), 'reference')));
  });

  it('does not let a phone create a document there either, or delete one', async () => {
    for (const path of ['reference/new', 'officialDates/new', 'config/new']) {
      await assertFails(setDoc(doc(asAlice(), path), { version: 1 }));
      await assertFails(setDoc(doc(signedOut(), path), { version: 1 }));
      await assertFails(deleteDoc(doc(signedOut(), path)));
    }
  });
});
