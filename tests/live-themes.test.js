// The live store with an in-memory Firestore and a signed-in fictional administrator. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const liveStore = new URL('../src/live-services.js', import.meta.url).href;
const moduleURL = source => `data:text/javascript,${encodeURIComponent(source)}`;
const mocks = {
  './firebase-app.js': moduleURL(`export const createApp = (_config, name = '[DEFAULT]') => ({ name });`),
  'firebase/auth': moduleURL(`
    const admin = { claims: { unsigned_admin: true }, signInProvider: 'google.com' };
    export const browserSessionPersistence = 'SESSION';
    export const GoogleAuthProvider = class {};
    export const getAuth = ({ name }) => ({ name, currentUser: null, async authStateReady() { this.currentUser = admin; } });
    export const getIdTokenResult = async user => user;
    export const setPersistence = null, signInAnonymously = null, signInWithPopup = null, signOut = null;
  `),
  'firebase/firestore': moduleURL(`
    export const data = new Map();
    let next = 0;
    export const getFirestore = app => app;
    export const collection = (_db, ...path) => path.join('/');
    export const doc = (parent, ...path) => path.length ? path.join('/') : parent + '/new-' + next++;
    export async function getDocs(path) {
      const docs = [...data].filter(([key]) => key.startsWith(path + '/')).map(([key, value]) => ({ id: key.split('/').at(-1), ref: key, data: () => value }));
      return { docs, size: docs.length };
    }
    export function writeBatch() {
      const steps = [];
      return { set: (ref, value) => steps.push(() => data.set(ref, value)), delete: ref => steps.push(() => data.delete(ref)),
        commit: async () => steps.forEach(step => step()) };
    }
    export const getDoc = null, setDoc = null, query = null, where = null, serverTimestamp = null, updateDoc = null;
  `)
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = context.parentURL === liveStore && mocks[specifier];
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context);
  }
});
const { createStore } = await import(`${liveStore}`).finally(() => hooks.deregister());
const { data } = await import(mocks['firebase/firestore']);
const theme = i => ({ title: `Theme ${i}`, summary: 'A neutral summary.', band: '3–5' });

async function adminStore(people) {
  data.clear();
  for (let i = 0; i < people; i++) data.set(`checkins/check-in-001/participants/person-${i}`, { response_id: `response-${i}` });
  const store = createStore({});
  assert.equal(await store.restoreAdmin(), true);
  return store;
}

test('Live themes are saved and read back once three people took part, and stay hidden below three', async () => {
  const three = await adminStore(3);
  assert.deepEqual(await three.saveThemes('check-in-001', [theme(1)]), [theme(1)]);
  assert.deepEqual(await three.themes('check-in-001'), [theme(1)]);
  const two = await adminStore(2);
  await two.saveThemes('check-in-001', [theme(1)]);
  assert.deepEqual(await two.themes('check-in-001'), []);
});

test('Live themes accept exactly 30 and refuse 31 without touching what was saved', async () => {
  const store = await adminStore(3);
  await store.saveThemes('check-in-001', Array.from({ length: 30 }, (_, i) => theme(i)));
  assert.equal((await store.themes('check-in-001')).length, 30);
  await assert.rejects(store.saveThemes('check-in-001', Array.from({ length: 31 }, (_, i) => theme(i))), /Too many themes/);
  assert.equal((await store.themes('check-in-001')).length, 30);
});
