Rails.application.routes.draw do
  root "workflows#index"
  post "/graphql", to: "graphql#execute"
  get "/session", to: "sessions#show"
  post "/session", to: "sessions#create"
  delete "/session", to: "sessions#destroy"
  post "/users", to: "users#create"

  # Team chat JSON API (Chat::* controllers), formerly the FastAPI service.
  scope path: "/api", module: :chat, as: :chat do
    post "login", to: "sessions#create"
    post "users", to: "users#create"
    get "rooms", to: "rooms#index"
    resources :messages, only: %i[index create update destroy]
  end
end
