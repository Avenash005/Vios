# Contributing to Signalboard

Use the development setup in [README.md](README.md). Run commands from the repository root. Keep work scoped to one issue and explain the user-facing change in the pull request.

## Where changes belong

- Edit the opportunity and organization seed data in `packages/catalog/src/catalog.json`. Use the organizer’s public application page. A listing title, category, description, and location should agree with that page.
- Link hubs to invitations published by the community itself. For repositories, check the good first issue label in the upstream issue tracker.
- Keep shared response models in `@signalboard/catalog` and client requests in `@signalboard/shared`. Web and mobile use the same account and opportunity identifiers.
- Add numbered SQL migrations in `apps/api/migrations`. Keep previously applied migrations intact. The migration runner executes migrations in filename order and records their versions in one transaction.
- Submit production content changes through the review queue. Seed inserts preserve existing database records. To correct existing seeded records in an installation, include a data migration.

## Before opening a pull request

1. Run `npm run typecheck`, `npm run build`, and `npm run export:mobile`.
2. Run `python -m pytest tests -q`. For changes to database behavior, set `TEST_DATABASE_URL` to a disposable PostgreSQL database. The tests create and remove isolated schemas.
3. Start the app, install Google Chrome, and run `npm run test:web`. Browser tests exercise the public app and run member/moderator workflows against a temporary database.
4. Include screenshots for layout changes and describe how you verified keyboard and small-screen behavior. State which platforms you ran for mobile changes.
5. Keep credentials, local database files, emulator data, and build output out of commits.

The project uses the MIT license. Contributions are distributed under the same terms.
