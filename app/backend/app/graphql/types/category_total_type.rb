module Types
  class CategoryTotalType < BaseObject
    graphql_name "CategoryTotal"
    field :category, CostCategory, null: false
    field :currency, String, null: false
    field :amount, Decimal, null: false
  end
end
