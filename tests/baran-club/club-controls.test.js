'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {normalize,resolve}=require('../../prototypes/baran-club/club-controls');

test('default preview state keeps club, points and tiers visible',()=>{
 assert.deepEqual(resolve({}),{clubEnabled:true,pointsEnabled:true,tiersEnabled:true});
});
test('pausing points keeps the club and tier progression available',()=>{
 assert.deepEqual(resolve({clubEnabled:true,pointsEnabled:false}),{clubEnabled:true,pointsEnabled:false,tiersEnabled:true});
});
test('pausing the whole club always pauses points and tiers',()=>{
 assert.deepEqual(resolve({clubEnabled:false,pointsEnabled:true}),{clubEnabled:false,pointsEnabled:false,tiersEnabled:false});
});
test('malformed or missing values fail to safe preview defaults',()=>{
 assert.deepEqual(normalize(null),{clubEnabled:true,pointsEnabled:true});
 assert.deepEqual(normalize({clubEnabled:0,pointsEnabled:0}),{clubEnabled:true,pointsEnabled:true});
});
