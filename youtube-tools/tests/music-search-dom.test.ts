import assert from "node:assert/strict";
import { test } from "node:test";
import { withFixture } from "./fixture-dom.ts";

const row = "ytmusic-responsive-list-item-renderer";
const filtered = "data-youtube-tools-video";

function watchEndpoint(videoId: string, musicVideoType: string) {
  return {
    watchEndpoint: {
      videoId,
      watchEndpointMusicSupportedConfigs: {
        watchEndpointMusicConfig: { musicVideoType },
      },
    },
  };
}

function textLink(navigationEndpoint: ReturnType<typeof watchEndpoint>) {
  return {
    navigationEndpoint: { browseEndpoint: {} },
    flexColumns: [
      {
        musicResponsiveListItemFlexColumnRenderer: {
          text: { runs: [{ navigationEndpoint }] },
        },
      },
    ],
  };
}

void test("Music search keeps tracks and filters clips linked through text, including recycled rows", () =>
  withFixture(
    {
      host: "music.youtube.com",
      path: "/search?q=fixture",
      html: `<ytmusic-app><${row} id="song">Synthetic song</${row}><${row} id="clip">Synthetic clip</${row}></ytmusic-app>`,
      prepare: (fixture) => {
        Object.assign(fixture.element("#song"), {
          data: {
            navigationEndpoint: watchEndpoint(
              "fixture0001",
              "MUSIC_VIDEO_TYPE_ATV",
            ),
          },
        });
        Object.assign(fixture.element("#clip"), {
          data: textLink(watchEndpoint("fixture0002", "MUSIC_VIDEO_TYPE_OMV")),
        });
      },
    },
    async (fixture) => {
      const song = fixture.element("#song");
      const clip = fixture.element("#clip");
      assert.equal(song.hasAttribute(filtered), false);
      assert.equal(clip.hasAttribute(filtered), true);
      Object.assign(clip, {
        data: textLink(
          watchEndpoint(
            "fixture0003",
            "MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK",
          ),
        ),
      });
      clip.textContent = "Synthetic uploaded track";
      await fixture.settle();
      assert.equal(clip.hasAttribute(filtered), false);
    },
  ));

for (const timing of ["before startup", "after startup"] as const) {
  void test("Music observes a document restored " + timing, async () => {
    let root: HTMLElement;
    await withFixture(
      {
        host: "music.youtube.com",
        path: "/watch?v=fixture0002",
        html: '<ytmusic-app><div id="movie_player"><video></video></div></ytmusic-app>',
        prepare(fixture) {
          root = fixture.document.documentElement;
          if (timing === "before startup") root.remove();
        },
      },
      async (fixture) => {
        if (timing === "after startup") {
          root.remove();
          await fixture.settle();
        }
        fixture.document.append(root);
        await fixture.settle();
        const video = fixture.element("video");
        let pauses = 0;
        Object.assign(video, {
          pause() {
            pauses++;
          },
        });
        fixture.signal(video, "play");
        assert.equal(pauses, 1);
        assert.equal(root.hasAttribute("data-youtube-tools-blocked"), true);
      },
    );
  });
}
