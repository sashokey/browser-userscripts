import { test } from 'node:test';
import { artifacts, barSelector, mutedRange, segment, withPlayer } from './player.ts';

for (const artifact of artifacts) {
  for (const [name, options, from, to] of [
    ['skips the complete adjacent muted range', { segments: mutedRange + segment('20%', '20%') }, 1.2, 4.1],
    ['leaves an unmuted segment playing', { segments: segment('10%', '10%', 'rgb(0, 128, 255)') }, 1.2, 1.2],
    ['ignores seekbar data from a different duration', { duration: 8 }, 1.2, 1.2],
    ['ignores live-channel pages', { path: '/examplechannel' }, 1.2, 1.2],
    ['reads logical segment positions', { segments: segment('20%', '20%', 'rgb(255, 0, 0)', 'inset-inline-start') }, 2.2, 4.1],
    ['skips native translucent muted segments on channel recording URLs', { path: '/examplechannel/video/123456', segments: segment('10%', '10%', 'rgba(212, 73, 73, 0.5)', 'inset-inline-start') }, 1.2, 2.1],
    ['preserves a manual seek beyond the muted range', {}, 7.2, 7.2],
    ['ignores invisible red segments', { segments: segment('10%', '10%', 'rgba(255, 0, 0, 0)') }, 1.2, 1.2],
    ['ignores a red segment removed from layout', { segments: mutedRange.replace('style="', 'style="display:none;') }, 1.2, 1.2],
    ['ignores a completely transparent red marker', { segments: mutedRange.replace('style="', 'style="opacity:0;') }, 1.2, 1.2],
    ['clips the final seek to the recording end', { segments: segment('90%', '10%') }, 9.2, 10],
  ] as const) {
    void test(`${artifact}: ${name}`, () => withPlayer(artifact, fixture => {
      fixture.seek(from);
      fixture.assertTime(to - 1e-9, to + 1e-9);
    }, options));
  }

  void test(`${artifact}: waits for playback after a paused manual seek into a muted range`, () => withPlayer(artifact, fixture => {
    fixture.seek(1.2, false);
    fixture.signal('timeupdate');
    fixture.assertTime(1.2);
    fixture.resume();
    fixture.assertTime(2.09, 2.11);
  }));

  void test(`${artifact}: waits for the new recording and its seekbar after SPA navigation`, () => withPlayer(artifact, fixture => {
    fixture.navigate('/videos/987654');
    fixture.seek();
    fixture.signal('timeupdate');
    fixture.assertTime(1.2);
    fixture.installPlayer();
    fixture.seek();
    fixture.assertTime(2.09, 2.11);
  }));

  void test(`${artifact}: discovers muted ranges added after initialization`, () => withPlayer(artifact, fixture => {
    fixture.target(barSelector).innerHTML = mutedRange;
    fixture.seek();
    fixture.assertTime(2.09, 2.11);
  }, { segments: '' }));

  void test(`${artifact}: accepts a native recording before the route changes`, () => withPlayer(artifact, fixture => {
    const root: { stateNode: { current?: object } } = { stateNode: {} };
    root.stateNode.current = root;
    const seekbar = fixture.target(barSelector);
    Object.defineProperty(seekbar, '__reactFiber$fixture', {
      enumerable: true,
      value: { return: root, memoizedProps: { vodID: '987654' } },
    });
    seekbar.innerHTML = mutedRange;
    fixture.video().replaceWith(fixture.document.createElement('video'));
    fixture.attachMedia();
    fixture.signal('loadedmetadata');
    fixture.navigate('/videos/987654');
    fixture.seek();
    fixture.assertTime(2.09, 2.11);
  }));
}
