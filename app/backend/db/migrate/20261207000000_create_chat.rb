class CreateChat < ActiveRecord::Migration[7.1]
  def change
    create_table :chat_users, id: :uuid do |t|
      t.string :username, null: false
      t.string :user_code, null: false
      t.timestamps
    end
    add_index :chat_users, :user_code, unique: true

    create_table :chat_rooms, id: :uuid do |t|
      t.string :name, null: false
      t.timestamps
    end

    create_table :chat_messages, id: :uuid do |t|
      t.references :room, type: :uuid, null: false, index: false, foreign_key: { to_table: :chat_rooms, on_delete: :cascade }
      t.references :user, type: :uuid, null: false, foreign_key: { to_table: :chat_users }
      t.text :message, null: false
      t.timestamps
    end
    add_index :chat_messages, %i[room_id created_at]
  end
end
