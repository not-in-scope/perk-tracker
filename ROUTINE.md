# Weekly routine

Follow these steps in order. Never print the value of `PERKS_PASSPHRASE`. Do not commit or push anything.

The session holds two clones side by side, `perk-tracker` (this repo) and `perk-tracker-data` (the encrypted vault).

## 1. Run the job

From the folder that holds both clones, run:

```
node perk-tracker/tools/job.js --vault-file=perk-tracker-data/vault.json
```

It prints one JSON object.

- If the command exits non-zero or the output has an `error` key, go to step 5.
- Otherwise the output has `today`, `nudges.create`, `nudges.keep`, and `digest`.

## 2. Create nudges

List the primary calendar's events from `today` through 40 days after `today`. A perk-tracker event is one whose description starts with `perk-tracker:`. That description is the event's tag.

For each item in `nudges.create`:

- If a perk-tracker event with the same tag exists and its title matches, do nothing.
- If a perk-tracker event with the same tag exists and its title differs, update the title.
- Otherwise create an all-day event on the item's `date`, titled with the item's `title`, with the item's `tag` as the whole description.

## 3. Remove stale nudges

Delete every perk-tracker event in that 40-day window whose tag is not in `nudges.keep`. Never delete an event whose description does not start with `perk-tracker:`.

## 4. Send the digest

If `digest` is not null, send one email to the address in the `PERKS_NOTIFY_EMAIL` environment variable. Use `digest.subject` as the subject and `digest.body` as the body, unchanged.

## 5. Report a failure

If any step failed, send one email to the address in `PERKS_NOTIFY_EMAIL` with the subject `Perk tracker failed`. The body names the step and gives the error text. Leave out the passphrase.

## 6. Finish

End with one line that gives the counts of events created, updated, and deleted, and says whether a digest was sent.
