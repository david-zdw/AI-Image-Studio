import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {loadSource,makeRN} from './support/studioMounted.mjs';

test('wheel feedback forwards only explicit calls on Android; older hosts and other platforms no-op',()=>{
  const {rn}=makeRN({});
  const calls=[];
  rn.Platform.OS='android';
  rn.NativeModules.StudioWheelFeedback={
    prepare:()=>calls.push('prepare'),detent:()=>calls.push('detent'),release:()=>calls.push('release'),
  };
  const [{prepareWheelFeedback,wheelDetent,releaseWheelFeedback}]=loadSource(rn,['ui/wheelFeedback.js']);
  assert.deepEqual(calls,[]);
  prepareWheelFeedback(); wheelDetent(); wheelDetent(); releaseWheelFeedback();
  assert.deepEqual(calls,['prepare','detent','detent','release']);
  rn.Platform.OS='ios';
  prepareWheelFeedback(); wheelDetent(); releaseWheelFeedback();
  rn.Platform.OS='android';
  rn.NativeModules.StudioWheelFeedback={};
  prepareWheelFeedback(); wheelDetent(); releaseWheelFeedback();
  delete rn.NativeModules.StudioWheelFeedback;
  prepareWheelFeedback(); wheelDetent(); releaseWheelFeedback();
  assert.deepEqual(calls,['prepare','detent','detent','release']);
});

test('new Android bridge carries each wheel ID and the app sound flag; legacy bridge stays quiet when explicitly off',()=>{
  const {rn}=makeRN({}),calls=[];
  const [{prepareWheelFeedback,wheelDetent,releaseWheelFeedback}]=loadSource(rn,['ui/wheelFeedback.js']);
  rn.NativeModules.StudioWheelFeedback={
    prepare:()=>calls.push('old-prepare'),detent:()=>calls.push('old-detent'),
    prepareWithSound:(...args)=>calls.push(['prepare',...args]),
    detentFromWheel:(...args)=>calls.push(args),release:()=>calls.push('release'),
  };
  prepareWheelFeedback();
  for(const name of ['camera','optic','focal','aperture'])wheelDetent(name);
  prepareWheelFeedback(false);wheelDetent('camera',false);releaseWheelFeedback();
  assert.deepEqual(calls,[['prepare',true],['camera',true],['optic',true],['focal',true],['aperture',true],['prepare',false],['camera',false],'release']);
  rn.NativeModules.StudioWheelFeedback={detent:()=>calls.push('old-detent')};
  wheelDetent('camera',false);
  assert.equal(calls.at(-1),'release');
  wheelDetent('camera');
  assert.equal(calls.at(-1),'old-detent');
});

test('shipped ratchet is a strong but brief three-contact PCM transient with headroom and no sustained tone',()=>{
  const wave=readFileSync(new URL('../android/app/src/main/res/raw/studio_wheel_detent.wav',import.meta.url));
  assert.equal(wave.toString('ascii',0,4),'RIFF');
  assert.equal(wave.readUInt32LE(4),wave.length-8);
  assert.equal(wave.toString('ascii',8,16),'WAVEfmt ');
  assert.equal(wave.readUInt16LE(20),1);
  assert.equal(wave.readUInt16LE(22),1);
  assert.equal(wave.readUInt32LE(24),48000);
  assert.equal(wave.readUInt16LE(34),16);
  assert.equal(wave.toString('ascii',36,40),'data');
  assert.equal(wave.readUInt32LE(40),wave.length-44);
  const samples=Array.from({length:(wave.length-44)/2},(_,i)=>wave.readInt16LE(44+2*i)/32768);
  const peak=xs=>Math.max(...xs.map(Math.abs));
  const rms=xs=>Math.sqrt(xs.reduce((s,x)=>s+x*x,0)/xs.length);
  assert.equal(samples.length/48,43);
  assert.equal(samples[0],0);
  assert.equal(samples.at(-1),0);
  assert.ok(peak(samples)>.74 && peak(samples)<.78,'gear impact is audible while keeping headroom');
  assert.ok(rms(samples)>.105 && rms(samples)<.125,'do not regress to the previous overly faint transient');
  assert.ok(peak(samples.slice(0,4))<.025);
  const impact=rms(samples.slice(0,240)), seat=rms(samples.slice(322,562)), rebound=rms(samples.slice(634,874));
  assert.ok(impact>seat && seat>rebound && rebound>.08,'three distinct, increasingly damped contacts');
  assert.ok(peak(samples.slice(-240))<.001,'the last 5 ms are effectively silent');
});
