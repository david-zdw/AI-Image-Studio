import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const gateway=fileURLToPath(new URL('../native-studio/src/main/java/studio/imagelab/bridge/Gateway.java',import.meta.url));
const jdk=spawnSync('javac',['-version']).status===0;
const fixture=String.raw`
package studio.imagelab.bridge;
import java.net.URI;
class ConnectionFixture {
  static final String ID="openai";
  static void check(boolean value) { if(!value) throw new AssertionError(); }
  static void equal(Object a,Object b) { if(!a.equals(b)) throw new AssertionError(a+" != "+b); }
  static void reject(Runnable f) { try { f.run(); } catch(IllegalArgumentException expected) { return; } throw new AssertionError("expected validation failure"); }
  public static void main(String[] args) {
    URI http=Gateway.endpoint(ID,"HTTP://Images.Example.invalid:8088/gateway/v1");
    equal(Gateway.origin(http),"http://images.example.invalid:8088");
    equal(Gateway.scope(ID,"https://Images.Example.invalid:443/v1"),"openai|https://images.example.invalid");
    equal(Gateway.origin(Gateway.endpoint(ID,"http://images.example.invalid:80/a")),"http://images.example.invalid");
    equal(Gateway.origin(Gateway.endpoint(ID,"http://[2001:db8::5]:8080/a")),"http://[2001:db8::5]:8080");
    for(String value:new String[]{"http://images.example.invalid","http://images.example.invalid:8089","https://images.example.invalid:8088","http://other.example.invalid:8088"})
      reject(()->Gateway.apiScope(ID,http,value));
    String scope=Gateway.apiScope(ID,http,"http://images.example.invalid:8088");
    check(Gateway.confirmed(scope,"openai|http://images.example.invalid:8088"));
    check(!Gateway.confirmed(scope,null));
    check(!Gateway.confirmed(scope,"grok|http://images.example.invalid:8088"));
    check(!Gateway.confirmed(scope,"openai|https://images.example.invalid:8088"));
    check(!Gateway.confirmed(scope,"openai|http://images.example.invalid:8089"));
    for(String value:new String[]{"http://api.openai.com./v1","http://@images.example.invalid","http://images.example.invalid:","http://images.example.invalid:0","http://images.example.invalid:65536","http://images.example.invalid/a?sig=offline","http://images.example.invalid/a#frag","http://images.example.invalid\\another"})
      reject(()->Gateway.endpoint(ID,value));
    reject(()->Gateway.secure(http.toString(),true));
    URI image=Gateway.secure("https://images.example.invalid:8443/a?sig=offline",true);
    check(Gateway.authenticateImage(image,"https://images.example.invalid:8443",0));
    check(!Gateway.authenticateImage(image,"https://images.example.invalid:8443",1));
    check(!Gateway.authenticateImage(image,"https://images.example.invalid",0));
    check(!Gateway.authenticateImage(image,"http://images.example.invalid:8443",0));
  }
}
`;

test('native policy: origin scopes, cleartext opt-in matching and HTTPS-only image auth', {skip:!jdk},()=>{
  const tmp=mkdtempSync(join(tmpdir(),'studio-connection-test-'));
  try{
    const src=join(tmp,'ConnectionFixture.java');
    writeFileSync(src,fixture);
    const compile=spawnSync('javac',['-encoding','UTF-8','-d',tmp,gateway,src],{encoding:'utf8'});
    assert.equal(compile.status,0,compile.stderr);
    const run=spawnSync('java',['-cp',tmp,'studio.imagelab.bridge.ConnectionFixture'],{encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
  }finally{rmSync(tmp,{recursive:true,force:true});}
});
