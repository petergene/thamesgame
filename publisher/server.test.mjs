import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowed} from './server.mjs';

test('Only game files can enter the release',()=>{
  for(const path of ['index.html','world.json','js/three.module.min.js','js/main.js']) assert(allowed(path));
  for(const path of ['../index.html','publisher/live.js','tools/live.mjs','js/private/token.js','js/../secret.js','.git/config','README.md']) assert(!allowed(path));
});
