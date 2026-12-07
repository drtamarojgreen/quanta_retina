Rails.application.routes.draw do
  root "workflows#index"
  post "/graphql", to: "graphql#execute"
  post "/session", to: "sessions#create"
  delete "/session", to: "sessions#destroy"
  post "/users", to: "users#create"
end
