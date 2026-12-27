# Hou Lab website

The website of the Hou Lab (Brain Tumor Computational Laboratory) at Brown University. To edit the text or pictures, see [EDITING.md](EDITING.md).

## One-time setup

1. **Turn on the website.** In this repository, open Settings > Pages and set Source to **GitHub Actions**. Then open Actions > Update website > Run workflow. The address appears on the finished run.
2. **Connect the editor.** Sign in to [app.pagescms.org](https://app.pagescms.org) with GitHub and install its GitHub App on the Hou-Lab-Brown organization, for this repository only.
3. **Test it.** Open the repository in Pages CMS, change one word, save, and check the website.
4. **Invite editors.** In Pages CMS, open Collaborators > Invite collaborator and enter their email address.

The site asks search engines not to list it. When it replaces the old site, turn off **Hide the site from Google** under Home page and contact.

## How it works

- `content/`: all text and pictures. Pages CMS edits these files.
- `.pages.yml`: the editing forms. If you rename a field here, rename it in `content/` and `build.mjs` too.
- `build.mjs`: turns `content/` into the three pages.
- `design/`: colors, fonts and the title artwork.
- `.github/workflows/deploy.yml`: rebuilds the site after every save. If a build fails, the site stays as it was.

Run it on your computer (needs Node 22 or newer):

    npm ci
    npm run check     # do the forms match the content?
    npm run preview   # build, then open http://localhost:8000

To undo a change, open its commit on GitHub and choose Revert.

## Notes

- The brain and chromosome artwork is an illustration, not lab data.
- Photos and figures were taken from the old website at low resolution. Replace them with the originals when possible.
