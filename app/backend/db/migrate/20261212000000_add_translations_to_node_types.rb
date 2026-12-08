# Component names and descriptions per locale ({"es" => "..."}); the English columns remain
# the source text and the fallback.
class AddTranslationsToNodeTypes < ActiveRecord::Migration[7.1]
  def change
    add_column :node_types, :label_translations, :jsonb, null: false, default: {}
    add_column :node_types, :description_translations, :jsonb, null: false, default: {}
  end
end
