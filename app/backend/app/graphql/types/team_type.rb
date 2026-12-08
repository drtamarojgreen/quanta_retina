module Types
  class TeamType < BaseObject
    graphql_name "Team"
    field :id, ID, null: false
    field :name, String, null: false
    field :my_role, TeamRole, null: false
    field :members, [MemberType], null: false
    field :project_count, Integer, null: false

    def my_role = object.role_of(context[:current_user])
    def members = object.memberships.includes(:user).sort_by { |m| [Team::ROLES.index(m.role), m.user.email] }.map { |m| { user: m.user, role: m.role } }
    def project_count = object.workflows.count
  end
end
