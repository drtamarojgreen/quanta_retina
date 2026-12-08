# Upsert the component catalog (db/catalog.yml).
CatalogLoader.load!

if ENV["ADMIN_EMAIL"].present? && ENV["ADMIN_PASSWORD"].present?
  User.find_or_create_by!(email: ENV["ADMIN_EMAIL"].downcase) do |admin|
    admin.password = ENV.fetch("ADMIN_PASSWORD")
    admin.role = "admin"
  end
end

# Team chat rooms (formerly seeded by backend/seed.py).
["General", "Blueprint Projects", "Development"].each do |name|
  Chat::Room.find_or_create_by!(name: name)
end

# The demo chat account has a well-known login code, so it is never seeded in production.
unless Rails.env.production?
  Chat::User.find_or_create_by!(username: "Tamaro") { |user| user.user_code = "TJG-8F42-A91C" }
end
