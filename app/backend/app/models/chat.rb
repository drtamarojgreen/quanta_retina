# Team chat (migrated from the former FastAPI "PrismQuanta Chat" service).
# Chat identities are separate from workflow-designer accounts: chat users sign in
# with a generated user code, and registration is gated by a shared token.
module Chat
  def self.table_name_prefix = "chat_"

  # The shared registration token comes from the environment only; without it, registration
  # is closed. (It used to default to a value shown in the sign-up form.)
  def self.registration_token = ENV["CHAT_REGISTRATION_TOKEN"].presence
end
