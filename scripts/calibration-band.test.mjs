import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, clampToCalibration, disableCalibration, fallbackInput, selectInput } from '../src/model.ts';
import { applicableCalibration, sliderSpec, updateNumeric } from '../src/settings-controls.ts';

const curve={id:'phone',inputDeviceId:7,sampleRate:48000,audioSource:9,fMin:59.37,fMax:17003.24};
const devices=[{id:7,builtIn:true},{id:8,builtIn:false}];
const settings={...defaults,inputDeviceId:7,calibrationId:'phone'};

test('unplugging the selected mic falls back to built-in and preserves gain reference and calibration choice',()=>{
  const external={...settings,inputDeviceId:8,referenceDeviceId:8};
  assert.equal(fallbackInput(external,devices),external);
  const remaining=[{id:9,builtIn:false},devices[0]];
  const next=fallbackInput(external,remaining);
  assert.deepEqual(next,{...external,inputDeviceId:7});
  assert.equal(applicableCalibration(next,[curve],remaining,9),curve);
  assert.equal(fallbackInput(next,devices),next);
  assert.equal(fallbackInput(defaults,devices),defaults);
});

test('switching inputs removes the calibrated band on USB and restores it on return or disconnect',()=>{
  const phone=clampToCalibration(settings,curve);
  const usb=selectInput(phone,devices[1],curve);
  assert.deepEqual([usb.low,usb.high,usb.calibrationId],[20,20000,curve.id]);
  assert.equal(applicableCalibration(usb,[curve],devices,8),undefined);
  const narrow={...usb,low:500,high:2000};
  assert.equal(fallbackInput(narrow,devices,curve),narrow);
  for(const next of [selectInput(narrow,devices[0],curve),fallbackInput(narrow,[devices[0]],curve)])
    assert.deepEqual(next,{...phone,referenceDeviceId:8});
  const off={...narrow,calibrationId:''};
  assert.deepEqual(selectInput(off,devices[0],curve),{...off,inputDeviceId:7});
});

test('turning calibration off restores the full band without changing input or measurement mode',()=>{
  for(const mode of ['Spectrum','RTA']) {
    const s={...settings,mode,low:120,high:4000};
    assert.deepEqual(disableCalibration(s),{...s,calibrationId:'',low:20,high:20000});
  }
});

test('band limits apply only to an enabled matching built-in calibration, including automatic input',()=>{
  assert.equal(applicableCalibration(settings,[curve],devices,8),curve);
  assert.equal(applicableCalibration({...settings,inputDeviceId:-1},[curve],devices,7),curve);
  for(const s of [{...settings,calibrationId:''},{...settings,inputDeviceId:8},{...settings,inputDeviceId:99},{...settings,inputDeviceId:-1}])
    assert.equal(applicableCalibration(s,[curve],devices,8),undefined);
  for(const mismatch of [{inputDeviceId:9},{sampleRate:44100},{audioSource:1}])
    assert.equal(applicableCalibration(settings,[{...curve,...mismatch}],devices,7),undefined);
  for(const key of ['low','high']) {
    assert.equal(sliderSpec(key,settings,curve).min,curve.fMin);
    assert.equal(sliderSpec(key,settings,curve).max,curve.fMax);
    assert.equal(sliderSpec(key,settings).min,20);
    assert.equal(sliderSpec(key,settings).max,20000);
  }
});

test('every log slider position and rounded endpoint stays inside calibration without crossing bands',()=>{
  for(const mode of ['RTA','Spectrum']) {
    const s=clampToCalibration({...settings,mode},curve);
    for(const key of ['low','high']) for(let position=0;position<=1000;position++) {
      const value=curve.fMin*(curve.fMax/curve.fMin)**(position/1000);
      const rounded=value>=1000?Math.round(value/10)*10:Math.round(value);
      const next=updateNumeric(s,key,rounded,curve);
      assert.ok(next.low>=curve.fMin && next.high<=curve.fMax && next.low<next.high);
    }
    assert.equal(updateNumeric(s,'low',Math.round(curve.fMin),curve).low,curve.fMin);
    assert.equal(updateNumeric(s,'high',20000,curve).high,curve.fMax);
    assert.equal(updateNumeric(s,'high',curve.fMax,curve).high,curve.fMax);
  }
});
