module Types
  class MemberType < BaseObject
    graphql_name "Member"
    field :user, UserType, null: false
    field :role, TeamRole, null: false
  end
end
