# Teams that share projects, task details on elements, tags shared across a workspace's
# projects, and an activity log that lets everyone with a project open pick up the others' edits.
class AddTeamsTasksAndTags < ActiveRecord::Migration[7.1]
  def change
    create_table :teams, id: :uuid do |t|
      t.string :name, null: false, limit: 100
      t.timestamps
    end

    create_table :team_memberships, id: :uuid do |t|
      t.references :team, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      t.references :user, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.string :role, null: false, limit: 10
      t.timestamps
    end
    add_index :team_memberships, %i[team_id user_id], unique: true
    add_check_constraint :team_memberships, "role IN ('owner', 'editor', 'viewer')", name: "team_memberships_role_check"

    add_reference :workflows, :team, type: :uuid, foreign_key: { on_delete: :nullify }
    # Bumped by every change to the project or anything in it (see Workflow#record_activity!).
    add_column :workflows, :revision, :bigint, null: false, default: 0

    create_table :workflow_activities, id: :uuid do |t|
      t.references :workflow, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      t.bigint :revision, null: false
      t.references :actor, type: :uuid, foreign_key: { to_table: :users, on_delete: :nullify }, index: false
      t.string :action, null: false, limit: 10
      t.string :subject_type, null: false, limit: 20
      t.uuid :subject_id
      t.string :subject_label, limit: 200
      t.datetime :created_at, null: false
    end
    add_index :workflow_activities, %i[workflow_id revision]
    add_check_constraint :workflow_activities, "action IN ('created', 'updated', 'removed')", name: "workflow_activities_action_check"

    change_table :workflow_nodes, bulk: true do |t|
      t.string :task_status, null: false, default: "not_started", limit: 12
      t.string :task_priority, null: false, default: "normal", limit: 8
      t.references :assignee, type: :uuid, foreign_key: { to_table: :users, on_delete: :nullify }
      t.text :notes
    end
    add_check_constraint :workflow_nodes, "task_status IN ('not_started', 'in_progress', 'blocked', 'done')", name: "workflow_nodes_task_status_check"
    add_check_constraint :workflow_nodes, "task_priority IN ('low', 'normal', 'high', 'urgent')", name: "workflow_nodes_task_priority_check"
    add_check_constraint :workflow_nodes, "notes IS NULL OR length(notes) <= 10000", name: "workflow_nodes_notes_length"
    add_index :workflow_nodes, %i[workflow_id task_status]

    # A tag belongs to one workspace: a team, or one person's own projects.
    create_table :tags, id: :uuid do |t|
      t.references :team, type: :uuid, foreign_key: { on_delete: :cascade }, index: false
      t.references :owner, type: :uuid, foreign_key: { to_table: :users, on_delete: :cascade }, index: false
      t.string :name, null: false, limit: 40
      t.string :color, null: false, limit: 10, default: "slate"
      t.timestamps
    end
    add_check_constraint :tags, "(team_id IS NULL) <> (owner_id IS NULL)", name: "tags_one_workspace"
    add_index :tags, "team_id, lower(name)", unique: true, where: "team_id IS NOT NULL", name: "index_tags_on_team_and_name"
    add_index :tags, "owner_id, lower(name)", unique: true, where: "team_id IS NULL", name: "index_tags_on_owner_and_name"

    create_table :workflow_node_tags, id: false do |t|
      t.references :workflow_node, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      t.references :tag, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
    end
    add_index :workflow_node_tags, %i[workflow_node_id tag_id], unique: true
  end
end
