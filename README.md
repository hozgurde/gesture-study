# Gesture video studies: jsPsych + GitHub Pages + DataPipe + Prolific

Runs video studies on Prolific (phones and computers), with no server of your own.
Each study is one config file in `studies/`; `js/config.js` picks which one runs.

```
 Prolific ──link──► GitHub Pages (this repo: index.html + js + studies/)
                        │   videos ◄── Cloudflare R2
                        │
                        ├─ start: ask DataPipe "which list?" ─► 0, 1, 2, 0, 1, 2, ...
                        └─ end:   send CSV to DataPipe ─► saved as a file in your Google Drive
                                  then redirect back to Prolific with the completion code
```

| Piece | What it does here |
|---|---|
| **jsPsych** | Runs the screens: consent, instructions, video trials, saving |
| **GitHub Pages** | Gives the study a public URL (`https://<you>.github.io/gesture-study/`) |
| **DataPipe** (pipe.jspsych.org) | Hands out list numbers in rotation; writes each participant's CSV to Google Drive |
| **Cloudflare R2** | Hosts the videos (free downloads) |

## Files

```
index.html                   the study page
check.html                   study checker: config problems, who sees what, do all videos load
js/config.js                 MAIN config: which study runs (ACTIVE_STUDY)
studies/study1_k.js       Study 1 (video_rating): one video, a question, two rating statements
studies/study2_compare.js    Study 2 (video_ranking): 3 versions side by side, ranked twice
studies/study3a_together.js  Study 3a (video_pair): 2 videos played together, which matches the speech better
studies/study3b_separate.js  Study 3b (video_pair): 2 videos played one at a time, same question
js/study-plan.js             checks study configs and works out each participant's trials
js/plugin-video-rating.js    trial screen for type video_rating
js/plugin-video-ranking.js   trial screen for type video_ranking
js/plugin-video-pair.js      trial screen for type video_pair
js/experiment.js             study flow: [consent] → instructions → [practice] → trials → feedback → save → Prolific
js/check.js                  code for check.html
css/style.css
tests/*.test.js              tests for the assignment rules (node --test)
tests/test_merge.py          tests for the merge tool (python -m unittest discover -s tests -p "test_*.py")
tools/merge_results.py       merge all participants' CSVs into one table per study
tools/make_demo_videos.py    placeholder videos for testing
vendor/                      jsPsych 8 + plugins (local copies)
```

The older side-by-side (pairwise) template is still in the repo but not used:
`js/plugin-pairwise-video.js`, `lists/`, `tools/prepare_stimuli.py`, `tools/build_lists.py`, `tools/decode_results.py`.

### Two kinds of study

Every config has a `type`, which sets the trial screen:

| `type` | Screen | Example |
|---|---|---|
| `video_rating` | One video, then one multiple-choice question and agree/disagree statements | Study 1 |
| `video_ranking` | Several versions of the same clip side by side, then drag-to-rank boards | Study 2 |
| `video_pair` | Two videos side by side, then "left / equally / right matches the speech better" | Studies 3a, 3b |

On both screens the answers stay locked until the video(s) have played to the end. Pausing,
switching tab/app or skipping ahead during the first viewing restarts the video(s). After one full
viewing they can be watched again. Next unlocks when everything is answered.

---

## Study 1: `study1_k` (video_rating)

- 39 utterances, each in 3 versions (conditions `unguided`, `A`, `B`), all under `kyle/` in R2:
  - 1–30: `kyle_<n>_<condition>.mp4`
  - el1–el6: `el<n>_M1/M2/M3.mp4` (M1 = unguided, M2 = A, M3 = B: set with `file_conditions`)
  - el7–el9: `el<n>_<condition>.mp4`
- 10, 20 and 30 are practice and come first, in that order. The other 36 are the real trials,
  in a new random order for each participant (question types mixed).
- Each participant gets one **list** (DataPipe hands them out in turn) and sees **one** version of each
  utterance. Inside each block, the real utterances get slots 1, 2, 3, 1, 2, 3, … in order
  (for 1–30: mod 10, then mod 3, counting 1–3):

  | Real utterances (slot) | List 0 (1,2,3) | List 1 (2,3,1) | List 2 (3,1,2) |
  |---|---|---|---|
  | slot 1: 1 4 7, 11 14 17, 21 24 27, el1 el4 el7 | unguided | A | B |
  | slot 2: 2 5 8, 12 15 18, 22 25 28, el2 el5 el8 | A | B | unguided |
  | slot 3: 3 6 9, 13 16 19, 23 26 29, el3 el6 el9 | B | unguided | A |
  | practice 10 / 20 / 30 | unguided / A / B | A / B / unguided | B / unguided / A |

  So each participant sees 12 of each version, and every 3 participants see every utterance in all 3 versions.
- Under each video: one 2-answer question and two 7-point statements.

## Study 2: `study2_compare` (video_ranking)

- 20 sets, each with 3 versions of the same clip (same speech audio), under `compare/` in R2,
  named `<setting>_<version>.mp4`:
  - group `dw`: versions `dw1`, `dw3`, `dw5`
  - group `side`: versions `side1`, `side4`, `side16`
  - settings in each group: kieks_7, lawrence_4, lawrence_6, nidal_3, nidal_5, scott_4, solomon_3,
    sophie_3, wayne_4, wayne_5
- No practice. The 20 sets come in a new random order for each participant (dw and side mixed).
- **Playback:** on screens 640 px or wider, the three videos are in a row and play together (sound from
  the first one only). On phones they are stacked and play one after another, each with sound.
- **Positions (balanced):** each video is labelled only "Video 1/2/3". Setting number i (counting from 0
  inside its group) on list k shows its versions in order `lists[(i + k) mod 3]`, with lists
  (1,2,3), (2,3,1), (3,1,2). Every 3 participants see each set with each version in each position once.
  Within one participant, each version is in each position 3 or 4 times per group.
- **Rankings:** two boards, Naturalness and Form quality. Each has Rank 1 (best) to Rank 3. Participants
  drag a video into a rank, or tap a video and then a rank. Dropping onto a filled rank swaps the two.
  Every rank must be filled on both boards.

## Studies 3a and 3b: `study3a_together`, `study3b_separate` (video_pair)

Two separate studies with the same question ("Please indicate which character's motion best matches
the speech, …") and three answers (left matches better / equally well matched / right matches better).
Each pair has a **target** side and an **other** side.

- **3a, together:** one "Play both videos" button; both play at once and **only the target is heard**
  (the other video is always muted). Answers unlock when both have ended.
  Test stimuli: target `kyle_x_A`, other `kyle_(x+1)_B` (motion of the next utterance; 30 → 1).
- **3b, separate:** a Play button under each video; only one can play at a time; each is heard with its
  own sound. Answers unlock when both have been watched to the end (✓ under each).
  Test stimuli: target `kyle_x_A`; other = the same `kyle_x_A` video, muted, with the sound of
  `kyle_(x+1)_A` (30 → 1), cut when the video ends.
- A side can name an `audio` file: its video then plays muted and that file's sound plays instead.
  In the configs, `pairs` is built with a small loop; replace it with the real files for the actual study.
- **Balance:** `lists: [[1, 2], [2, 1]]` (1 = target, 2 = other). Pair i on list k uses list (i + k) mod 2,
  so each participant has the target on the left in 15 of 30 pairs, and every 2 participants see each pair
  both ways round. DataPipe "Number of conditions" = 2; recruit in multiples of 2.
- The 30 pairs come in a random order; on phones the two videos stay side by side (smaller).

## Make a new study

1. Copy the existing config of the same type (`studies/study1_k.js` or `studies/study2_compare.js`)
   to `studies/<new_id>.js` and set `id: "<new_id>"` (it must match the file name).
2. Edit it, and give it a new `version`.
   - **video_rating:** `video_base_url`, `video_file`, `conditions`, `lists`, `practice`, `order`,
     `likert`, `blocks` (questions and answers; a block or item can override `video_file` and
     `file_conditions`), `texts`.
   - **video_ranking:** `video_base_url`, `video_file` (with `{setting}` and `{version}`), `groups`,
     `lists`, `order`, `rankings`, `texts`.
   - **video_pair:** `video_base_url`, `playback` (`together` / `separate`), `pairs`, `lists`, `order`,
     `question`, `answers` (3), `texts`.
3. Open `check.html?study=<new_id>` and fix anything it reports.
4. Set `ACTIVE_STUDY: "<new_id>"` in `js/config.js` (or test with `?study=<new_id>` first).
5. Give it its own DataPipe experiment with "Number of conditions" = the number of lists.

---

## 1. Test on your own computer

Needs Python 3 (browsers won't play videos from `file://`):

```bash
cd gesture-study
python -m http.server 8000
```

Use **`http://localhost:8000`**, not `http://127.0.0.1:8000`: the bucket's CORS policy (section 3) lists
`localhost`, and from another address the videos play but aren't downloaded in advance.

| Page | What it does |
|---|---|
| `http://localhost:8000/check.html` | checks the active study's config, shows who sees what, tests every video URL |
| `http://localhost:8000/check.html?study=study2_compare` | the same for Study 2 |
| `http://localhost:8000/?debug=1&list=0` | runs the active study (try `list=1` and `list=2` too) |
| `http://localhost:8000/?debug=1&study=study2_compare&list=0` | runs Study 2 |

| URL option | What it does |
|---|---|
| `debug=1` | data is downloaded at the end; TODO text allowed; a yellow line above each trial shows what is playing and why |
| `list=1` | use that list (0, 1 or 2) instead of asking DataPipe |
| `study=<id>` | run `studies/<id>.js` instead of `ACTIVE_STUDY` |
| `videos=<folder>/` | (with `debug=1`) take the videos from another folder |

After you change a file, reload with **Ctrl+Shift+R** (Cmd+Shift+R on a Mac): otherwise the browser
may keep using its cached copy of the old file.

Before the videos are online you can use local copies:

- **Real videos:** download the folder from Google Drive (it arrives as a zip), unzip it to e.g.
  `raw_videos/k_30/`, and add `&videos=raw_videos/k_30/` (also works for `check.html`).
  `raw_videos/` is not committed.
- **Placeholders** (labelled "utterance 12   A", a tone per condition; needs ffmpeg), e.g. for Study 1:
  ```bash
  python tools/make_demo_videos.py --pattern "kyle_{utterance}_{condition}.mp4" --ids 1-30 --conditions unguided A B --out raw_videos/demo_k --audio
  python tools/make_demo_videos.py --pattern "el{utterance}_{condition}.mp4" --ids 1-6 --conditions M1 M2 M3 --out raw_videos/demo_k --audio
  python tools/make_demo_videos.py --pattern "el{utterance}_{condition}.mp4" --ids 7-9 --conditions unguided A B --out raw_videos/demo_k --audio
  ```
  then use `&videos=raw_videos/demo_k/`.

Tests for the assignment rules (optional, needs Node 18+): `node --test`

## 2. Test on a phone

- **Layout only:** in Chrome, open DevTools (F12) → device toolbar (Ctrl+Shift+M, or Cmd+Shift+M on a Mac) → pick an iPhone or Pixel.
  For Study 2 this also switches to the stacked, one-after-another playback (reload after switching).
- **Real phone, easiest:** after putting the site online (section 4), open
  `https://<you>.github.io/gesture-study/?debug=1&list=0` (add `&study=study2_compare` for Study 2) on the phone.
- **Real phone, same Wi-Fi:** with `python -m http.server 8000` running, open
  `http://<your-computer-ip>:8000/?debug=1&list=0` on the phone. Find the IP with `ipconfig` (Windows),
  `ipconfig getifaddr en0` (macOS) or `hostname -I` (Linux); allow Python through the firewall if asked.
  This makes the folder visible to your network while the server runs. Videos play, but aren't downloaded
  in advance (that address isn't in the CORS list).
- Turn the sound on. If possible try both an iPhone (Safari) and an Android phone (Chrome).
  For Study 2, try dragging and tap-then-rank on the phone.

## 3. Host the videos on Cloudflare R2

Google Drive can't serve the videos: its links use file IDs, not names, and the files are private.

1. **Account.** Sign up at https://dash.cloudflare.com/sign-up and verify your email.
2. **Turn on R2.** In the dashboard sidebar open **R2 Object Storage**. The first time, Cloudflare asks
   you to subscribe to R2 and add a payment method. The free tier (10 GB storage, free downloads)
   is far more than needed (Study 1 ≈ 25 MB, Study 2 ≈ 40 MB).
3. **Bucket.** Click **Create bucket**, name it (e.g. `gesture-stimuli`), keep the default location,
   and create it.
4. **Make it public.** Open the bucket → **Settings** → **Public access** → **R2.dev subdomain** →
   **Allow Access** (confirm when asked). Copy the **Public R2.dev Bucket URL** it shows
   (looks like `https://pub-1234abcd….r2.dev`).
5. **CORS** (lets the study download videos in advance). Same Settings page → **CORS policy** → **Add** / **Edit**, paste:
   ```json
   [
     {
       "AllowedOrigins": ["https://<your-github-username>.github.io", "http://localhost:8000"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
   Origins not in this list still play the videos; they just aren't downloaded in advance.
6. **Upload.** In the bucket's **Objects** tab, create one folder per study (`kyle`, `compare`) and
   upload that study's files into it.
   (Command-line alternative: `rclone copy <folder> r2:gesture-stimuli/kyle --progress`,
   after setting up an rclone remote called `r2` with an R2 API token.)
7. **Point the study at it.** In the study config set `video_base_url` to your URL from step 4 plus the
   folder, e.g. `"https://pub-1234abcd….r2.dev/kyle/"` or `".../compare/"`.
8. **Check.** Open `http://localhost:8000/check.html` (and `?study=study2_compare`): every video should be
   OK with type `video/mp4`. Open one video link from the table: if you see "This bucket cannot be viewed",
   step 4 isn't done.
9. **Before the full run:** Cloudflare says r2.dev links are rate-limited and meant for development.
   They're fine for testing and a pilot. For the real run, connect a custom domain to the bucket
   (Settings → Custom Domains; the domain must be on Cloudflare) and use that in `video_base_url`.

## 4. Put it online with GitHub Pages

1. Create a **public** repo on GitHub (Pages is free only for public repos), e.g. `gesture-study`, and push this folder:
   ```bash
   git remote add origin https://github.com/<you>/gesture-study.git
   git push -u origin main
   ```
2. On GitHub: **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**.
3. After about a minute: `https://<you>.github.io/gesture-study/check.html`, then `…/?debug=1&list=0`.

Because the repo is public, `.gitignore` keeps out `raw_videos/` and `results/`. Note that anyone can read
the study configs (including the questions) and the video file names, which show the condition.

## 5. Save data to Google Drive with DataPipe

Make **one DataPipe experiment per study** (each has its own rotation counter and Drive folder).

1. Go to **https://pipe.jspsych.org**, sign up, and connect your Google account.
2. **New Experiment** → **Google Drive** → title (e.g. `gesture-study2`) → optionally choose a Drive folder → **Create**.
3. In its settings:
   - **Accept new data**: on (turn it off outside collection windows; the ID is public in the page source)
   - **Condition assignment**: on, **Number of conditions = 3** (= the number of `lists`; set before recruiting, don't change mid-study)
   - **Session limit**: target N plus a buffer
4. Put the **Experiment ID** in `datapipe_id` in the study config.
   Study 1 has `yX60Fm6IHF4A`; Study 2 is still `""` (data is downloaded until you set it).

Without `debug=1`, each participant gets the next list in rotation and their CSV appears in Drive.
If an upload fails, the file is downloaded on the participant's device and they're asked to send it to you.

To test saving: open the site without `debug` but with `&list=0` (so no rotation slot is used), finish,
and check that a file appeared in Drive. Without `debug` the study refuses to start while any TODO text is left.

## 6. Set up the Prolific study

One Prolific study per study config.

- **Study URL** (add `&study=<id>` if it isn't the `ACTIVE_STUDY`):
  `https://<you>.github.io/gesture-study/?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`
  (choose "I'll use URL parameters").
- **Completion**: "redirect"; put the completion code in `prolific_completion_code` and a second
  "no consent" code in `prolific_no_consent_code` (study config). A study with an empty or
  missing `texts.consent` has no consent screen and doesn't need the "no consent" code.
- **Devices**: both studies allow phones, tablets and computers (`allow_mobile: true`), so allow all three.
  Study 2 downloads about 40 MB of video per participant; you may want to mention that in the description.
- **Balance**: recruit in multiples of 3. People who drop out leave their list short; check the
  `list_index` counts in the data and top up with a small extra Prolific study whose URL adds `&list=<k>`.
  A participant who reloads the page keeps the same list.

## 7. Before launching

- [ ] No TODO text left in the study config (`check.html` lists any).
- [ ] Consent text (`texts.consent`) replaced with your IRB-approved version (empty or missing = no consent screen); time estimate checked in the pilot.
- [ ] Prolific codes, `datapipe_id`, `video_base_url` set; DataPipe conditions = 3.
- [ ] Study 2: the three `sophie_6_side*.mp4` files in R2 renamed to `sophie_3_side*.mp4`.
- [ ] `check.html` on the GitHub Pages URL: no warnings, every video OK.
- [ ] Bump `version` whenever you change anything.
- [ ] Do the whole study yourself on a computer, an iPhone and an Android phone, with sound.
- [ ] Pilot with a few participants and check every column of the data, and the "videos failed" answers.

## What gets recorded

One row per screen; the trial rows are the ones that matter. Data file name:
`<version>_list<k>_<PROLIFIC_PID>_<SESSION_ID>.csv`.

**Study 1 (`task = video_rating`):**

| Column | Meaning |
|---|---|
| `is_practice`, `position` | practice (1–3) or real trial (1–36, in the order shown) |
| `utterance`, `block`, `condition`, `slot`, `src` | which video was shown (`condition` is always unguided/A/B; `src` is the real file) |
| `question`, `answers` | as shown (answers as a JSON list) |
| `answer`, `answer_label` | chosen answer: index from 0, and its text |
| `likert_humanlike`, `likert_fits_speech` | 1 = Strongly disagree … 7 = Strongly agree |
| `rt` | ms from the answers unlocking to pressing Next |
| `trial_duration`, `plays`, `replays`, `interruptions`, `video_errors` | viewing details |

**Study 2 (`task = video_ranking`):**

| Column | Meaning |
|---|---|
| `position` | 1–20, in the order shown |
| `setting`, `group`, `rotation` | which set, and which of the 3 left-to-right orders was used |
| `video1`, `video2`, `video3` | the version shown at each position (left to right, or top to bottom on phones) |
| `naturalness_rank1` … `naturalness_rank3` | the version ranked 1st (best), 2nd, 3rd for naturalness |
| `form_rank1` … `form_rank3` | the same for form quality |
| `naturalness_ranking`, `form_ranking` | the same as JSON lists, best first |
| `playback` | `together` (row) or `one_by_one` (phones) |
| `srcs` | the three files, as a JSON list |
| `rt`, `trial_duration`, `plays`, `replays`, `interruptions`, `video_errors` | as in Study 1 |

**Studies 3a/3b (`task = video_pair`):**

| Column | Meaning |
|---|---|
| `position`, `pair`, `rotation` | order shown, which pair, which side order was used |
| `left_role`, `right_role` | `target` / `other` on each side |
| `left_video`, `left_audio`, `right_video`, `right_audio` | files on each side (`*_audio` empty = the video's own sound) |
| `answer`, `answer_label` | 0 = left, 1 = equal, 2 = right |
| `preferred` | `target`, `equal` or `other` (side-independent) |
| `playback`, `plays_left`, `plays_right` | `together` / `separate`, and how often each side was played |
| `rt`, `trial_duration`, `interruptions`, `video_errors` | as in Study 1 |

On every row: `prolific_pid`, `study_id` (Prolific), `session_id`, `study_config`, `study_version`,
`list_index`, `list`, `device` (phone/tablet/desktop), `debug`, and at the end `user_agent`, `screen`.
The feedback row has `response` with the "videos failed or stuttered" answer and comments.

## After collection: merge the data

DataPipe saves one CSV per participant. Download the Drive folder(s) and run:

```bash
python tools/merge_results.py results/              # writes results/merged/<study>_merged.csv
python tools/merge_results.py results/ --version k1-0.2   # keep only one study version
python tools/merge_results.py results/ --include-debug       # also keep your own ?debug=1 runs
```

It makes one table per study, whatever list each participant had, in columns that don't depend on
the list (one row per participant and trial):

- **Study 1:** as recorded (`condition` is already the real version; practice rows have `is_practice = true`).
- **Study 2:** one row per participant × set × version: `version`, `shown_position`, `naturalness_rank`,
  `form_rank` (1 = best), so the three left-to-right orders line up.
- **Studies 3a/3b:** `target_side`, `preferred` (target / equal / other), `target_video`, `target_audio`,
  `other_video`, `other_audio`, `plays_target`, `plays_other`.

Debug runs and the same session uploaded twice are skipped; it prints participants per list and a short
summary per study. The output is UTF-8 with a BOM, so Excel shows all characters correctly.
