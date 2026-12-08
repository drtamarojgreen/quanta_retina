module Types
  class TagType < BaseObject
    graphql_name "Tag"
    field :id, ID, null: false
    field :name, String, null: false
    field :color, String, null: false, description: "One of slate, blue, green, amber, red, purple, teal, pink"
  end
end
