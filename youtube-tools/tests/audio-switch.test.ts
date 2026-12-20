import assert from "node:assert/strict";
import { test } from "node:test";
import { hosts, preferences } from "./fixture-dom.ts";
import {
  exercise,
  watch,
  playerFixture,
  resetSource,
  settleSource,
  type Session,
} from "./audio-fixture.ts";

const exclusions: [string, (s: Session) => void][] = [
  [
    "ad reported by the player",
    (s) => {
      s.native.ad = 1;
    },
  ],
  [
    "ad overlay",
    (s) => {
      s.player.classList.add("ad-showing");
    },
  ],
  [
    "live stream",
    (s) => {
      s.data.isLive = true;
    },
  ],
  [
    "DVR",
    (s) => {
      s.data.allowLiveDvr = true;
    },
  ],
  [
    "windowed live",
    (s) => {
      s.data.isWindowedLive = true;
    },
  ],
  [
    "premiere",
    (s) => {
      s.data.isPremiere = true;
    },
  ],
  [
    "unavailable item",
    (s) => {
      s.data.isPlayable = false;
    },
  ],
  [
    "wrong item",
    (s) => {
      s.data.video_id = "otherClip01";
    },
  ],
  [
    "empty identifier",
    (s) => {
      s.data.video_id = "";
    },
  ],
  [
    "bad metadata",
    (s) => {
      Object.assign(s.player, { getVideoData: () => null });
    },
  ],
  [
    "unavailable player data",
    (s) => {
      Object.assign(s.player, {
        getVideoStats() {
          throw new Error("unavailable");
        },
      });
    },
  ],
  [
    "unavailable API",
    (s) => {
      Object.assign(s.player, { updateVideoData: undefined });
    },
  ],
  [
    "no audio format",
    (s) => {
      s.formats.afmt = "0";
    },
  ],
  [
    "ambiguous video format",
    (s) => {
      s.formats.fmt = "";
    },
  ],
  [
    "invalid time",
    (s) => {
      s.clock.currentTime = NaN;
    },
  ],
  [
    "negative time",
    (s) => {
      s.clock.currentTime = -1;
    },
  ],
  [
    "unknown duration",
    (s) => {
      s.clock.duration = NaN;
    },
  ],
  [
    "unbounded duration",
    (s) => {
      s.clock.duration = Infinity;
    },
  ],
  [
    "end of item",
    (s) => {
      s.clock.currentTime = s.clock.duration - 0.1;
    },
  ],
  [
    "ended media",
    (s) => {
      s.clock.ended = true;
    },
  ],
  [
    "media error",
    (s) => {
      Object.defineProperty(s.media, "error", { value: { code: 3 } });
    },
  ],
  [
    "cued player",
    (s) => {
      s.native.mode = 5;
    },
  ],
  [
    "unstarted player",
    (s) => {
      s.native.mode = -1;
    },
  ],
  [
    "second player",
    (s) => {
      s.player.after(s.player.cloneNode(true));
    },
  ],
  [
    "second main element",
    (s) => {
      s.media.after(s.media.cloneNode(true));
    },
  ],
  [
    "detached media",
    (s) => {
      s.media.remove();
    },
  ],
  [
    "detached player",
    (s) => {
      s.player.remove();
    },
  ],
  [
    "picture in picture",
    (s) => {
      Object.defineProperty(s.f.document, "pictureInPictureElement", {
        value: s.media,
      });
    },
  ],
];

for (const host of hosts) {
  for (const silence of ["mute", "zero volume"]) {
    function silenceOutput(s: Session): void {
      s.clock.muted = silence === "mute";
      s.clock.volume = silence === "zero volume" ? 0 : 0.6;
    }

    function restoreOutput(s: Session): void {
      s.clock.muted = false;
      s.clock.volume = 0.6;
      s.signal("volumechange");
    }

    for (const phase of ["before click", "before tick"]) {
      void test(
        host + " waits for audible output with " + silence + " " + phase,
        () =>
          exercise(host, false, (s) => {
            s.clock.muted = false;
            if (phase === "before click") silenceOutput(s);
            s.click();
            if (phase === "before tick") silenceOutput(s);
            s.tick();
            s.tick();
            assert.equal(s.f.storage.values.get("audioOnly"), true);
            s.check();
            s.signal("volumechange");
            s.tick();
            s.check();
            restoreOutput(s);
            s.tick();
            s.tick();
            s.check(true);
          }),
      );
    }
    void test(
      host +
        " never changes paused media in " +
        silence +
        " until output returns",
      () =>
        exercise(host, false, (s) => {
          s.clock.paused = true;
          s.native.mode = 2;
          silenceOutput(s);
          s.click();
          s.tick();
          s.check();
          restoreOutput(s);
          s.check(true);
        }),
    );
    void test(host + " allows immediate return to video with " + silence, () =>
      exercise(host, true, (s) => {
        silenceOutput(s);
        s.click();
        s.tick();
        s.check(false);
      }),
    );
    void test(
      host + " cancels the saved " + silence + " request when unchecked",
      () =>
        exercise(host, false, (s) => {
          silenceOutput(s);
          s.click();
          s.tick();
          s.click();
          restoreOutput(s);
          s.tick();
          s.check();
        }),
    );
    void test(
      host + " cancels the saved " + silence + " request after navigation",
      () =>
        exercise(host, false, (s) => {
          silenceOutput(s);
          s.click();
          s.tick();
          s.f.navigate("/");
          s.f.navigate(watch);
          restoreOutput(s);
          s.tick();
          s.check();
        }),
    );
    void test(host + " must not switch an ad after " + silence, () =>
      exercise(host, false, (s) => {
        silenceOutput(s);
        s.click();
        s.tick();
        s.native.ad = 1;
        restoreOutput(s);
        s.tick();
        s.check();
      }),
    );
    void test(
      host +
        " ignores stale volume events after " +
        silence +
        " and media replacement",
      () =>
        exercise(host, false, (s) => {
          silenceOutput(s);
          s.click();
          s.tick();
          s.signal("emptied");
          restoreOutput(s);
          s.tick();
          s.check();
        }),
    );
  }
  for (const audio of [false, true]) {
    const title = host + (audio ? " audio to video " : " video to audio ");
    const check = (
      name: string,
      run: (s: Session) => void | Promise<void>,
      path = watch,
    ) => {
      void test(title + name, () => exercise(host, audio, run, path));
    };

    check(
      "changes the active stream on the next tick without a reload",
      (s) => {
        s.click();
        assert.equal(s.button.getAttribute("aria-checked"), String(!audio));
        assert.equal(s.f.storage.values.get("audioOnly"), !audio);
        s.check();
        s.clock.currentTime += 0.12;
        s.tick();
        s.tick();
        s.check(!audio);
      },
    );
    check("keeps a paused clip paused at the exact position", (s) => {
      s.native.mode = 2;
      s.clock.paused = true;
      s.click();
      s.check(!audio);
      s.tick();
      s.check(!audio);
    });
    check("can start at time zero", (s) => {
      s.clock.currentTime = 0;
      s.click();
      s.tick();
      s.check(!audio);
    });
    check("keeps a paused seek paused until settled", (s) => {
      s.native.mode = 2;
      s.clock.paused = true;
      s.clock.seeking = true;
      s.click();
      s.tick();
      s.check();
      s.clock.seeking = false;
      s.signal("seeked");
      s.check(!audio);
    });
    check("honors a pause during the wait", (s) => {
      s.click();
      s.native.mode = 2;
      s.clock.paused = true;
      s.signal("pause");
      s.check(!audio);
    });
    check("waits for a seek to finish", (s) => {
      s.clock.seeking = true;
      s.click();
      s.tick();
      s.check();
      s.clock.currentTime += 8;
      s.clock.seeking = false;
      s.signal("seeked");
      s.tick();
      s.check(!audio);
    });
    check("waits through temporary buffering", (s) => {
      s.native.mode = 3;
      s.clock.readyState = 1;
      s.click();
      s.tick();
      s.check();
      s.native.mode = 1;
      s.clock.readyState = 4;
      s.tick();
      s.check(!audio);
    });
    check(
      "does not copy the mode from the wrong video in a playlist",
      (s) => {
        s.click();
        s.data.video_id = "otherClip01";
        s.tick();
        s.check();
      },
      watch + "&list=PLdemo&index=1",
    );
    check(
      "keeps the active playlist and its index",
      (s) => {
        s.click();
        s.tick();
        s.check(!audio);
        assert.equal(
          s.f.window.location.pathname + s.f.window.location.search,
          watch + "&list=PLdemo&index=1",
        );
      },
      watch + "&list=PLdemo&index=1",
    );
    check("does not switch a preview instead of the watch item", (s) => {
      const preview = s.f.document.createElement("video");
      s.player.before(preview);
      s.click();
      s.f.signal(preview, "timeupdate");
      s.check();
      s.tick();
      s.check(!audio);
    });
    check("ignores input for a mode that is already active", (s) => {
      s.formats.fmt = audio ? "396" : "0";
      s.click();
      s.tick();
      s.check();
    });
    check("cancels a second click before dispatch", (s) => {
      s.click();
      s.click();
      s.tick();
      s.check();
    });
    check("honors only the final choice in a burst", (s) => {
      s.click();
      s.click();
      s.click();
      s.tick();
      s.tick();
      s.check(!audio);
    });
    check("returns from the new stream at its current position", (s) => {
      s.click();
      s.tick();
      s.formats.fmt = audio ? "396" : "0";
      s.clock.currentTime = 630.12;
      s.click();
      s.tick();
      s.check(!audio, audio);
    });
    check("does not discard a preference if storage refuses the save", (s) => {
      s.f.storage.values.set = () => {
        throw new Error("storage unavailable");
      };
      s.click();
      s.tick();
      s.check();
      assert.equal(s.button.getAttribute("aria-checked"), String(audio));
    });
    check(
      "updates the button but leaves playback alone on a remote change",
      (s) => {
        s.f.change("audioOnly", !audio, true);
        s.tick();
        s.check();
        assert.equal(s.button.getAttribute("aria-checked"), String(!audio));
      },
    );
    check("drops a stale local choice even after two remote changes", (s) => {
      s.click();
      s.f.change("audioOnly", audio, true);
      s.f.change("audioOnly", !audio, true);
      s.tick();
      s.check();
    });
    check("leaves a replacement player untouched", (s) => {
      s.click();
      s.player.replaceWith(s.player.cloneNode(true));
      const other = playerFixture(s.f, audio);
      s.tick();
      other.tick();
      s.check();
      other.check();
    });
    check("drops a stale request after leaving and returning", (s) => {
      s.click();
      s.f.navigate("/feed/library");
      s.f.navigate(watch);
      s.tick();
      s.check();
    });
    check("does not switch after the route changes silently", (s) => {
      s.click();
      s.f.window.history.replaceState({}, "", "/watch?v=otherClip01");
      s.tick();
      s.check();
    });
    check("cancels requests on pagehide", (s) => {
      s.click();
      s.f.signal(s.f.window, "pagehide");
      s.tick();
      s.check();
    });
    check("cancels requests on history traversal", (s) => {
      s.click();
      s.f.signal(s.f.window, "popstate");
      s.tick();
      s.check();
    });
    check("ignores an unrelated interface repaint", (s) => {
      s.click();
      s.f.signal(s.f.window, "updateui");
      s.tick();
      s.check(!audio);
    });
    check("does not repeat a throwing player action", (s) => {
      let attempts = 0;
      Object.assign(s.player, {
        updateVideoData() {
          attempts++;
          throw new Error("unavailable");
        },
      });
      s.click();
      s.tick();
      s.tick();
      assert.equal(attempts, 1);
      s.check();
    });
    check("stops a request after its deadline", (s) => {
      const view = s.f.window;
      const original = view.setTimeout;
      let deadline: (() => void) | undefined;
      view.setTimeout = (cb, ms) => {
        if (
          typeof cb === "function" &&
          typeof ms === "number" &&
          ms > 0 &&
          ms <= 2000
        )
          deadline = () => {
            Reflect.apply(cb, view, []);
          };
        return 123;
      };
      try {
        s.click();
      } finally {
        view.setTimeout = original;
      }
      assert.ok(deadline !== undefined, "A stalled request needs a deadline");
      deadline();
      s.tick();
      s.check();
    });

    for (const [name, exclude] of exclusions) {
      for (const phase of ["at click", "at dispatch"]) {
        check("ignores " + name + " " + phase, (s) => {
          if (phase === "at click") exclude(s);
          const detached = !s.button.isConnected;
          s.click();
          if (phase === "at dispatch") exclude(s);
          s.tick();
          s.check();
          assert.equal(
            s.f.storage.values.get("audioOnly"),
            detached ? audio : !audio,
          );
        });
      }
    }
    for (const event of ["abort", "emptied", "ended", "error"]) {
      check("cancels on " + event, (s) => {
        s.click();
        s.signal(event);
        s.tick();
        s.check();
      });
    }
    for (const rate of [0.25, 0.5, 1, 1.5, 2]) {
      check("keeps native controls at " + String(rate) + "x", (s) => {
        s.clock.playbackRate = rate;
        s.clock.muted = false;
        s.click();
        s.tick();
        s.check(!audio);
      });
    }
    for (const key of ["Enter", " "]) {
      check("accepts " + JSON.stringify(key) + " once when held", (s) => {
        s.key(key);
        s.key(key, true);
        s.tick();
        s.check(!audio);
      });
    }
    check("retains undo across an old-source clock tick", (s) => {
      s.click();
      s.tick();
      s.click();
      s.tick();
      s.check(!audio);
      resetSource(s, 1);
      settleSource(s, !audio);
      s.check(!audio, audio);
    });
    check(
      "keeps a paused undo when the new format arrives silently",
      async (s) => {
        s.clock.paused = true;
        s.native.mode = 2;
        s.click();
        s.click();
        s.check(!audio);
        s.formats.fmt = audio ? "396" : "0";
        await s.f.until(() => s.calls() === 2);
        s.check(!audio, audio);
      },
    );
    for (const event of ["yt-navigate-start", "yt-navigate-finish"]) {
      check("discards a pending request on a window-targeted " + event, (s) => {
        s.click();
        s.f.signal(s.f.window, event);
        s.tick();
        s.check();
      });
    }
    for (const mode of [1, 3]) {
      for (const when of ["before", "during"]) {
        check(
          "accepts undo " + when + " reset in player state " + String(mode),
          (s) => {
            s.click();
            s.tick();
            s.check(!audio);
            if (when === "before") s.click();
            resetSource(s, mode);
            if (when === "during") s.click();
            s.check(!audio);
            settleSource(s, !audio);
            s.check(!audio, audio);
          },
        );
      }
    }
    check(
      "accepts undo and redo during a reset without extra commands",
      (s) => {
        s.click();
        s.tick();
        resetSource(s, 1);
        s.click();
        s.click();
        settleSource(s, !audio);
        s.check(!audio);
      },
    );
    check(
      "discards a reversal if navigation occurs during source loading",
      (s) => {
        s.click();
        s.tick();
        resetSource(s, 3);
        s.click();
        s.f.navigate("/feed/library");
        s.f.navigate(watch);
        settleSource(s, !audio);
        s.check(!audio);
      },
    );
    check(
      "discards a reversal if the media fails during source loading",
      (s) => {
        s.click();
        s.tick();
        resetSource(s, 1);
        s.click();
        s.signal("error");
        settleSource(s, !audio);
        s.check(!audio);
      },
    );
    for (const path of [
      "/watch",
      watch + "&v=otherClip01",
      "/watch?v=otherClip01",
    ]) {
      check(
        "rejects a mismatched or ambiguous watch route " + path,
        (s) => {
          s.click();
          s.tick();
          s.check();
        },
        path,
      );
    }
    for (const flag of ["fullscreen", "background"]) {
      check("allows switching in " + flag, (s) => {
        const doc = s.f.document;
        if (flag === "fullscreen")
          Object.defineProperty(doc, "fullscreenElement", { value: s.player });
        else Object.defineProperty(doc, "hidden", { value: true });
        s.click();
        s.tick();
        s.check(!audio);
      });
    }
  }
}

void test("a local switch only updates playback in the triggering tab", async () => {
  const shared = preferences({ audioOnly: false });
  await exercise(
    "www.youtube.com",
    false,
    async (first) => {
      await exercise(
        "m.youtube.com",
        false,
        (second) => {
          first.click();
          first.tick();
          second.tick();
          assert.equal(second.button.getAttribute("aria-checked"), "true");
          first.check(true);
          second.check();
        },
        watch,
        shared,
      );
    },
    watch,
    shared,
  );
});
