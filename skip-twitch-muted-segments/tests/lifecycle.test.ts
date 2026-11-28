import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, barSelector, mutedRange, playerSelector, segment, withPlayer } from './player.ts';

for (const artifact of artifacts) {
  void test(`${artifact}: repeated execution preserves a single set of resources`, () => withPlayer(artifact, fixture => {
    const initial = { ...fixture.resources };
    fixture.execute();
    fixture.execute();
    assert.deepEqual(fixture.resources, initial);
    fixture.seek();
    fixture.assertTime(2.09, 2.11);
  }));

  void test(`${artifact}: stays idle without a player`, () => withPlayer(artifact, fixture => {
    const initial = { ...fixture.resources };
    for (let index = 0; index < 20; index++) fixture.document.body.append(fixture.document.createElement('div'));
    assert.deepEqual(fixture.resources, { ...initial, intervals: 0 });
  }, { empty: true }));

  void test(`${artifact}: stops scanning after the player is removed`, () => withPlayer(artifact, fixture => {
    fixture.target(playerSelector).remove();
    assert.equal(fixture.resources.scans, 1);
    assert.equal(fixture.resources.intervals, 0);
  }));

  void test(`${artifact}: processes a player already playing when initialized`, () => withPlayer(artifact, fixture => {
    fixture.seek();
    fixture.execute();
    fixture.assertTime(2.09, 2.11);
  }, { deferScript: true }));

  void test(`${artifact}: discovers a late player through its media events`, () => withPlayer(artifact, fixture => {
    const scans = fixture.resources.scans;
    fixture.installPlayer();
    fixture.seek();
    fixture.assertTime(2.09, 2.11);
    assert.equal(fixture.resources.scans, scans);
  }, { empty: true }));

  void test(`${artifact}: follows a replaced player and seekbar`, () => withPlayer(artifact, fixture => {
    fixture.seek();
    fixture.assertTime(2.09, 2.11);
    fixture.installPlayer({ segments: segment('10%', '30%') });
    fixture.seek();
    fixture.assertTime(4.09, 4.11);
  }));

  void test(`${artifact}: safely ignores missing seekbars until a later media event`, () => withPlayer(artifact, fixture => {
    fixture.target(barSelector).remove();
    fixture.seek();
    fixture.assertTime(1.2);
    fixture.target(playerSelector).insertAdjacentHTML('beforeend', `<div data-a-target="player-seekbar">${mutedRange}</div>`);
    fixture.signal('timeupdate');
    fixture.assertTime(2.09, 2.11);
  }));

  void test(`${artifact}: ignores live SPA routes and resumes on a recording route`, () => withPlayer(artifact, fixture => {
    fixture.navigate('/examplechannel');
    fixture.seek();
    fixture.assertTime(1.2);
    fixture.navigate('/examplechannel/video/654321');
    fixture.installPlayer();
    fixture.seek();
    fixture.assertTime(2.09, 2.11);
  }));
}
