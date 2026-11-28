import { test } from 'node:test';
import { artifacts, withPlayer } from './player.ts';

for (const artifact of artifacts) {
  void test(`${artifact}: ignores non-HTML seekbar markers instead of seeking`, () => withPlayer(artifact, fixture => {
    fixture.seek();
    fixture.assertTime(1.2);
  }, { segments: '<svg><rect data-test-selector="seekbar-segment__segment" style="inset-inline-start:10%;width:10%;background-color:rgba(212,73,73,0.5)"></rect></svg>' }));
}
