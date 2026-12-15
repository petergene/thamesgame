import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowed} from './server.mjs';

test('Only game files can enter the release',()=>{
  for(const path of ['index.html','world.json','js/three.module.min.js','js/main.js']) assert(allowed(path));
  for(const path of ['../index.html','publisher/live.js','tools/live.mjs','js/private/token.js','js/../secret.js','.git/config','README.md']) assert(!allowed(path));
});

import {patchFor} from './server.mjs';
test('Only presentation changes preserve the game instance',()=>{
  const source='<style>button{color:red}</style><button id="go">Cast off</button>';
  const v=patchFor(source,'a');
  const next=patchFor(source.replace('red','blue').replace('Cast off','Sail'),'a');
  assert.equal(v.shape,next.shape);
  assert.deepEqual(next.buttons,[['go','Sail']]);
  assert.equal(next.css,'button{color:blue}');
  assert.notEqual(v.shape,patchFor(source,'b').shape);
  assert.notEqual(v.shape,patchFor(source+'<div></div>','a').shape);
  assert.notEqual(v.shape,patchFor(source.replace('go','stop'),'a').shape);
  assert.equal(patchFor(source+'<style></style>','a'),null);
});
