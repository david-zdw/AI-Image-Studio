import test from 'node:test';
import assert from 'node:assert/strict';
import {PROVIDER_ORDER,getProvider} from '../src/core/providers.js';
import {generationPlan,modelListPlan,retrievalAuth,serviceEndpoint} from '../src/core/requestPlan.js';
import {cleanSettings,validatedProfile} from '../src/ui/model.js';

const provider='openai';
const prior=cleanSettings().providers[provider];
const draft={...prior,baseUrl:'HTTP://Images.Example.invalid:8088/gateway/',endpointPath:'/v1/images/generations'};

test('all built-in channels default to HTTPS (custom-only placeholder is not routable)',()=>{
  for(const id of PROVIDER_ORDER){
    const base=getProvider(id).baseUrl;
    assert.match(base,/^https:\/\//);
    if(id!=='openai-compatible'){
      assert.equal(serviceEndpoint(id,base).protocol,'https:');
      assert.throws(()=>serviceEndpoint(provider,base.replace('https:','http:')));
    }
    assert.equal(serviceEndpoint(id,draft.baseUrl).origin,'http://images.example.invalid:8088');
  }
});

test('custom HTTP is preserved, scoped and never stores a secret or confirmation in the JS config',()=>{
  const cfg=validatedProfile(provider,prior,{...draft,key:'off-line-fixture',confirmedOrigin:'ignore'});
  assert.equal(cfg.baseUrl,'http://images.example.invalid:8088/gateway');
  assert.equal(cfg.key,undefined);
  assert.equal(cfg.confirmedOrigin,undefined);
  assert.equal(cleanSettings({providers:{[provider]:cfg}}).providers[provider].baseUrl,cfg.baseUrl);
  const generation=generationPlan(provider,cfg,{prompt:'offline',size:'1024x1024',quality:'auto'});
  const models=modelListPlan(provider,cfg);
  for(const request of [generation,models]){
    assert.equal(request.credentialOrigin,'http://images.example.invalid:8088');
    assert.match(request.url,/^http:\/\/images\.example\.invalid:8088\/gateway\//);
    assert.equal(request.auth,'bearer');
  }
  assert.equal(serviceEndpoint(provider,'http://images.example.invalid:80/a').origin,'http://images.example.invalid');
});

test('base address and API path do not accept embedded authority, credentials or signed URLs',()=>{
  for(const base of ['ftp://images.example.invalid','//images.example.invalid','https://api.example.com','http://key@images.example.invalid','http://@images.example.invalid','http://images.example.invalid:/x','http://images.example.invalid:0','http://images.example.invalid:65536','http://images.example.invalid/x?arg=1','http://images.example.invalid/x#f','http://images.example.invalid\\other.invalid']) assert.throws(()=>serviceEndpoint(provider,base),base);
  for(const path of ['//other.example.invalid/x','/a?query','/a#fragment','/a\\b','/a b']) assert.throws(()=>validatedProfile(provider,prior,{...draft,endpointPath:path}),path);
});

test('returned URLs stay HTTPS and carry credentials only on the initial same-origin fetch',()=>{
  const direct={credentialOrigin:'https://images.example.invalid:8443',auth:'bearer'};
  assert.equal(retrievalAuth(direct,'https://images.example.invalid:8443/a?sig=offline'),'bearer');
  assert.equal(retrievalAuth(direct,'https://images.example.invalid:8443/b?sig=offline',1),'none');
  assert.equal(retrievalAuth(direct,'https://images.example.invalid/a'),'none');
  assert.equal(retrievalAuth(direct,'https://cdn.example.invalid/a'),'none');
  assert.throws(()=>retrievalAuth({...direct,credentialOrigin:'http://images.example.invalid:8443'},'http://images.example.invalid:8443/a'));
});
