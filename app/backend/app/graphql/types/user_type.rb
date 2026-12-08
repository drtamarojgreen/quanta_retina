module Types
  class UserType < BaseObject
    graphql_name "User"
    description "A person, as teammates see them"
    field :id, ID, null: false
    field :email, String, null: false
  end
end
