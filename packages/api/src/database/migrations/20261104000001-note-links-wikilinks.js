"use strict";

/**
 * `note_links` grows from title-only wikilinks to full ones: `raw_target` keeps the text inside
 * `[[…]]` as written, `from_block` records the block holding the link ("" for prose), `label` and
 * `to_block` carry `|label` and the `#anchor`, and `reason` explains unresolved links
 * ('not_found' | 'ambiguous'; null when resolved). The table is fully derived from note Markdown
 * (rebuilt on every write), so the fresh dev table replaces the old rows instead of migrating them.
 * Existing deployments get their rows back from the background link backfill at API startup
 * (NotesService.onApplicationBootstrap), not from this migration.
 */
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("note_links", { transaction });
      await queryInterface.createTable(
        "note_links",
        {
          from_note_id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
            references: { model: "notes", key: "id" },
            onDelete: "CASCADE",
          },
          // "" for links in top-level prose; components carry their block id.
          from_block: { type: Sequelize.STRING, allowNull: false, defaultValue: "", primaryKey: true },
          raw_target: { type: Sequelize.STRING, allowNull: false, primaryKey: true },
          label: { type: Sequelize.STRING, allowNull: true },
          to_note_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: "notes", key: "id" },
            onDelete: "SET NULL",
          },
          to_block: { type: Sequelize.STRING, allowNull: true },
          reason: { type: Sequelize.STRING, allowNull: true },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("note_links", ["to_note_id"], { transaction });
    }),

  down: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("note_links", { transaction });
      await queryInterface.createTable(
        "note_links",
        {
          from_note_id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
            references: { model: "notes", key: "id" },
            onDelete: "CASCADE",
          },
          target_title: { type: Sequelize.STRING, allowNull: false, primaryKey: true },
          to_note_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: "notes", key: "id" },
            onDelete: "SET NULL",
          },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("note_links", ["to_note_id"], { transaction });
    }),
};
