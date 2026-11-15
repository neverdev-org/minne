"use strict";

/**
 * notes (a tree per space via parent_id/position), note_links (wikilinks),
 * threads + thread_notes (conversation bookkeeping) and note_versions (unified
 * diffs; `base_version` marks the oldest version a merged row's diff starts from).
 */
const uuidPk = (Sequelize) => ({
  type: Sequelize.UUID,
  defaultValue: Sequelize.literal("uuid_generate_v4()"),
  primaryKey: true,
});
const timestamps = (Sequelize) => ({
  created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
  updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
});
const fk = (Sequelize, model, onDelete, allowNull = false) => ({
  type: Sequelize.UUID,
  allowNull,
  references: { model, key: "id" },
  onDelete,
});

module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "notes",
        {
          id: uuidPk(Sequelize),
          space_id: fk(Sequelize, "spaces", "CASCADE"),
          // Nested pages: nullable self-reference, same space, no cycles (enforced in the service).
          parent_id: fk(Sequelize, "notes", "SET NULL", true),
          position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          title: { type: Sequelize.STRING, allowNull: false, defaultValue: "Untitled" },
          markdown: { type: Sequelize.TEXT, allowNull: false, defaultValue: "" },
          blocks: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
          outline: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
          version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
          created_by: fk(Sequelize, "users", "SET NULL", true),
          updated_by: fk(Sequelize, "users", "SET NULL", true),
          updated_by_client: { type: Sequelize.STRING, allowNull: false, defaultValue: "web" },
          ...timestamps(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("notes", ["space_id", "updated_at"], { transaction });
      await queryInterface.addIndex("notes", ["space_id", "parent_id", "position"], { transaction });
      await queryInterface.sequelize.query(
        "CREATE INDEX notes_space_lower_title_idx ON notes (space_id, lower(title));",
        { transaction },
      );

      await queryInterface.createTable(
        "note_links",
        {
          from_note_id: { ...fk(Sequelize, "notes", "CASCADE"), primaryKey: true },
          target_title: { type: Sequelize.STRING, allowNull: false, primaryKey: true },
          to_note_id: fk(Sequelize, "notes", "SET NULL", true),
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("note_links", ["to_note_id"], { transaction });

      await queryInterface.createTable(
        "threads",
        {
          id: uuidPk(Sequelize),
          space_id: fk(Sequelize, "spaces", "CASCADE"),
          user_id: fk(Sequelize, "users", "CASCADE"),
          client_id: { type: Sequelize.STRING, allowNull: false },
          client_name: { type: Sequelize.STRING, allowNull: false },
          title: { type: Sequelize.STRING, allowNull: true },
          summary: { type: Sequelize.TEXT, allowNull: true },
          decisions: { type: Sequelize.JSONB, allowNull: true },
          started_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
          last_write_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
          ...timestamps(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("threads", ["user_id", "client_id", "last_write_at"], { transaction });
      await queryInterface.addIndex("threads", ["space_id", "last_write_at"], { transaction });

      await queryInterface.createTable(
        "thread_notes",
        {
          thread_id: { ...fk(Sequelize, "threads", "CASCADE"), primaryKey: true },
          note_id: { ...fk(Sequelize, "notes", "CASCADE"), primaryKey: true },
          action: { type: Sequelize.STRING, allowNull: false, primaryKey: true },
          at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("thread_notes", ["note_id"], { transaction });

      await queryInterface.createTable(
        "note_versions",
        {
          id: uuidPk(Sequelize),
          note_id: fk(Sequelize, "notes", "CASCADE"),
          version: { type: Sequelize.INTEGER, allowNull: false },
          base_version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          diff: { type: Sequelize.TEXT, allowNull: false },
          client_id: { type: Sequelize.STRING, allowNull: false },
          thread_id: fk(Sequelize, "threads", "SET NULL", true),
          user_id: fk(Sequelize, "users", "SET NULL", true),
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("note_versions", ["note_id", "version"], { unique: true, transaction });
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("note_versions", { transaction });
      await queryInterface.dropTable("thread_notes", { transaction });
      await queryInterface.dropTable("threads", { transaction });
      await queryInterface.dropTable("note_links", { transaction });
      await queryInterface.dropTable("notes", { transaction });
    }),
};
