module Types
  class TeamRole < BaseEnum
    value "OWNER", value: "owner", description: "Manages the team's members and edits its projects"
    value "EDITOR", value: "editor", description: "Edits the team's projects"
    value "VIEWER", value: "viewer", description: "Reads the team's projects"
  end
end
