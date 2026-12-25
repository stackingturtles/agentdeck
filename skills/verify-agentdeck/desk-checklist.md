# Desk checklist

About 30 minutes. This is an estimate; nobody has timed it yet.

For each step, say **pass**, or say what you saw instead. If one fails, carry on with the next.

**Two rules**

- Your own agents are on the deck too. Press only the keys that say `alpha`, `beta`, `gamma`, `delta` or `stranger`. APPROVE, DENY and STOP act on the key with the **white border**, so look at that first.
- Never stop your own Rex server. Step 10 uses a separate one.

## Before you start

1. Quit the Elgato app if it is running.
2. Open the Rex app, with Remote Control on in its settings.
3. Open two terminal windows in the project folder. **D** runs AgentDeck, **H** runs the helper.
4. Paste this in both:

   ```sh
   deck() { PATH=/usr/bin:/bin "$(which node)" dist/main.js; }
   desk() { node skills/verify-agentdeck/scripts/desk.ts "$@"; }
   ```

5. In H: `make build && desk setup`. Wait for `setup: ready`, about half a minute.

## 1. Start

1. In D: `deck`

**Pass:** within 3 seconds the deck shows agent keys and a bottom row with APPROVE, DENY, STOP, NEXT and BRIGHT. No line in D starts with `Warning`.

## 2. Picture and keys

1. In D: Ctrl-C, then `desk faces`
2. Press the four corner keys: top left, top right, bottom left, bottom right.
3. From your normal seat, read every key.
4. Ctrl-C.

**Pass:** D says key 0, 7, 24 and 31, in that order. All keys are upright, and you can read every name and state word. The white border and the word `codex` are easy to see. After Ctrl-C the deck shows its logo.

## 3. Agent keys

1. In D: `deck`. Compare the deck with your Rex tabs.
2. In H: `desk add`. Watch for a new key, `delta`.
3. In H: `desk hello delta`. Watch its key.
4. In H: `desk write delta`. Watch its key.
5. In H: `desk remove delta`. Watch its key.

**Pass:** there is one key for every Claude Code and Codex pane, with the right folder name, and none for other panes. `delta` appears, says WORKING and then DONE, then says PERMISSION in amber ahead of all keys that are not amber, and disappears. Each happens within a second of the change in Rex.

## 4. Jump and border

1. Click another app, such as Finder, so that it is in front.
2. Press `alpha`.
3. In H: `desk write beta`. Watch the keys change places.

**Pass:** Rex comes to the front within a second, on alpha's pane, and `alpha` gets a white border. When `beta` turns amber and moves ahead, `alpha` moves one key on and the border moves with it.

## 5. NEXT

Press only `alpha`, `beta`, `gamma` or `stranger`, never your own agents, and check the white border first. NEXT also goes to your own agents if they are waiting. Do not answer those.

1. In H: `desk status`. Note the mode of alpha, such as `manual mode on`. You need it in step 6.
2. In H: `desk write alpha`
3. Press NEXT four times, a second or two apart.

**Pass:** Rex goes from one waiting agent to the next, and `alpha` and `beta` both get their turn.

## 6. APPROVE

Press only `alpha`, `beta`, `gamma` or `stranger`, never your own agents, and check the white border first.

1. Press `alpha`, check that it has the border, and press APPROVE.
2. In H: `desk status`
3. In H: `desk write alpha`

   **Pass:** alpha has written `file-1.txt`, once. Its mode in `desk status` is the one you noted. The second request asks again.

4. Press APPROVE. In H: `desk two alpha`. Press APPROVE **twice, quickly**. Then in H: `desk status`

   **Pass:** APPROVE and DENY go dim for a second. alpha has written `file-3.txt` but not `file-4.txt`, and is asking about that one.

5. Press APPROVE once more, then in H: `desk question alpha`. Click Finder, then press APPROVE.

   **Pass:** the question is still unanswered, and Rex comes to the front on it.

6. In alpha's pane, press Escape.
7. In H: `desk stranger`. Press `stranger`, click Finder, then press APPROVE.

   **Pass:** the question about trusting the folder is still unanswered, and Rex comes to the front on it.

8. In H: `desk remove stranger`
9. Press `gamma`, then APPROVE.

   **Pass:** APPROVE is dim, and nothing happens in gamma's pane.

## 7. DENY

Press only `alpha`, `beta`, `gamma` or `stranger`, never your own agents, and check the white border first.

1. Press `beta`, check that it has the border, and press DENY.
2. In H: `desk status`
3. In H: `desk hello beta`

**Pass:** beta has written no file, and it answers the hello. If none of your own agents is waiting, NEXT is now dim, and pressing it does nothing.

## 8. STOP

Press only `alpha`, `beta`, `gamma` or `stranger`, never your own agents, and check the white border first.

1. In H: `desk story alpha`
2. Press `alpha`, check that it has the border, and press STOP.

   **Pass:** alpha stops writing, and its key says IDLE within 5 seconds.

3. In H: `desk write beta`
4. In D: Ctrl-C, then `deck`. Nothing is selected now.
5. Press APPROVE, DENY and STOP.

   **Pass:** nothing changes in the panes of alpha, beta and gamma. beta still asks.

## 9. BRIGHT

1. Press BRIGHT four times, slowly.

**Pass:** it says 40%, 15%, 100% and 70%, and the deck looks different each time. The last looks like the start.

## 10. Lost and found

1. In H: `deck`

   **Pass:** H says that the deck is in use, and keeps running.

2. In D: Ctrl-C.

   **Pass:** within 5 seconds H takes over the deck and the keys appear.

3. In H: Ctrl-C. In D: `deck`. Press BRIGHT once, for 40%.
4. Unplug the deck. Wait 5 seconds. Plug it in again.

   **Pass:** D says once that the deck is gone. Within 5 seconds of plugging in, all keys are back, as dim as before.

5. In D: Ctrl-C. In H: `desk server start`, about 15 seconds. It prints a command. Run that in D.
6. In H: `desk server stop`

   **Pass:** within 5 seconds the top left key says REX NOT REACHABLE, and the other agent keys are dark.

7. In H: `desk server start`

   **Pass:** no later than 5 seconds after H says `server: ready`, the key `alpha` is back.

8. In D: Ctrl-C, then `deck`

## 11. Remote Control off

1. In the Rex app's settings, turn Remote Control off.
2. Press `alpha`.

   **Pass:** the key says FAILED for a moment and then has the white border. D says that Remote Control must be on.

3. Turn Remote Control on again. Click Finder. Press `alpha`.

   **Pass:** Rex comes to the front on alpha's pane.

## 12. Exit

1. In D: Ctrl-C, then `echo $?`. Then `deck` again, and Ctrl-C.

**Pass:** the deck shows its logo, D says 0, and AgentDeck can open the deck again straight away.

## Just look

This is no pass or fail. In D: `deck`. Let the Mac sleep for a minute and wake it. Do the keys come back by themselves, and after how long? Then Ctrl-C.

## Afterwards

In H: `desk clean`. This closes the throwaway session and removes its folders.
