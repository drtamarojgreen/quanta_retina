module Mutations
  # Teams and who is in them; moving a project into or out of a team. Team owners manage
  # members; a project's owner (its creator) decides which team it belongs to.
  module TeamMutations
    extend ActiveSupport::Concern

    included do
      field :create_team, Types::TeamType, null: false, description: "Create a team, with yourself as its owner" do
        argument :name, String, required: true
      end

      field :rename_team, Types::TeamType, null: false do
        argument :team_id, GraphQL::Types::ID, required: true
        argument :name, String, required: true
      end

      field :add_team_member, Types::TeamType, null: false, description: "Add someone with an account, by email" do
        argument :team_id, GraphQL::Types::ID, required: true
        argument :email, String, required: true
        argument :role, Types::TeamRole, required: true
      end

      field :set_team_member_role, Types::TeamType, null: false do
        argument :team_id, GraphQL::Types::ID, required: true
        argument :user_id, GraphQL::Types::ID, required: true
        argument :role, Types::TeamRole, required: true
      end

      field :remove_team_member, Types::TeamType, null: true, description: "Remove someone (or leave, with your own id). Null once you have left." do
        argument :team_id, GraphQL::Types::ID, required: true
        argument :user_id, GraphQL::Types::ID, required: true
      end

      field :set_workflow_team, Types::WorkflowType, null: false, description: "Move a project into a team, or back to your own projects with null" do
        argument :workflow_id, GraphQL::Types::ID, required: true
        argument :team_id, GraphQL::Types::ID, required: false
      end
    end

    def create_team(name:)
      user = require_user!
      Team.transaction do
        team = Team.create!(name: name)
        team.memberships.create!(user: user, role: "owner")
        team
      end
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    def rename_team(team_id:, name:)
      team = managed_team!(team_id)
      team.update!(name: name)
      team
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    def add_team_member(team_id:, email:, role:)
      team = managed_team!(team_id)
      user = User.find_by("lower(email) = ?", email.to_s.strip.downcase)
      raise not_found(I18n.t("graphql.errors.no_account_for_email", email: email.to_s.strip)) unless user

      team.memberships.create!(user: user, role: role)
      team.memberships.reset
      team
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    def set_team_member_role(team_id:, user_id:, role:)
      team = managed_team!(team_id)
      membership = team.memberships.find_by(user_id: user_id) || raise(not_found(I18n.t("graphql.errors.not_a_member")))
      keep_an_owner!(team, membership) if membership.role == "owner" && role != "owner"
      membership.update!(role: role)
      team.memberships.reset
      team
    end

    def remove_team_member(team_id:, user_id:)
      user = require_user!
      team = user.teams.find_by(id: team_id) || raise(not_found(I18n.t("graphql.errors.team_not_found")))
      leaving = user_id.to_s == user.id.to_s
      managed_team!(team_id) unless leaving # anyone may leave; only owners remove others
      membership = team.memberships.find_by(user_id: user_id) || raise(not_found(I18n.t("graphql.errors.not_a_member")))
      keep_an_owner!(team, membership) if membership.role == "owner"
      Team.transaction do
        membership.destroy!
        # Tasks assigned to them in the team's projects they can no longer open are unassigned.
        WorkflowNode.where(workflow_id: team.workflows.where.not(owner_id: membership.user_id).select(:id), assignee_id: membership.user_id).update_all(assignee_id: nil)
      end
      leaving ? nil : team.tap { |t| t.memberships.reset }
    end

    def set_workflow_team(workflow_id:, team_id: nil)
      user = require_user!
      workflow = Workflow.accessible_to(user).find_by(id: workflow_id) || raise(not_found(I18n.t("graphql.errors.workflow_not_found")))
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.only_project_owner_moves"), extensions: { code: "FORBIDDEN" }) unless workflow.owner_id == user.id

      team = team_id ? editable_team!(team_id) : nil
      workflow.move_to_team!(team)
      changed!(workflow, "updated", "team", team&.id, team&.name)
      workflow
    end

    private

    def managed_team!(team_id)
      team = require_user!.teams.find_by(id: team_id) || raise(not_found(I18n.t("graphql.errors.team_not_found")))
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.team_owners_only"), extensions: { code: "FORBIDDEN" }) unless team.role_of(context[:current_user]) == "owner"

      team
    end

    def keep_an_owner!(team, membership)
      others = team.memberships.where(role: "owner").where.not(id: membership.id).exists?
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.team_needs_owner"), extensions: { code: "VALIDATION_FAILED" }) unless others
    end
  end
end
