# QuantaGraph - Undirected Network Graph Prototype

This project is a C++ console application for Windows that demonstrates the rendering of an undirected network graph. It is a rapid application development prototype designed to visually represent graph structures with varying complexity directly within the terminal.

## Features

*   **Multiple Graph Views:** The application cycles through three predefined graph layouts:
    *   A simple 4-node graph.
    *   An intermediate 8-node graph.
    *   A more complex 16-node graph.
*   **Variable Node Sizing:** Nodes are rendered as squares of 'x' characters, with their size indicating visual proximity:
    *   **Close Node:** 5x5 characters
    *   **Medium Node:** 3x3 characters
    *   **Far Node:** 1x1 character
*   **Edge Rendering:** Connections between nodes are drawn using `/` and `\` characters to represent lines.
*   **Graph View:** The application renders a static 4-node graph representing a core CBT exercise.
*   **Node Labels:** Nodes are labeled.
*   **Variable Node Sizing:** Nodes are rendered as squares of 'X' characters, with their size indicating visual proximity:

*   **Occlusion:** The application demonstrates occlusion by drawing nodes on top of the edges, making it appear as if the nodes are closer to the viewer.

## Building and Running

This application is designed to be compiled with g++ on a Windows system.

1.  **Compile the code:**
    Open a terminal or command prompt and run the following g++ command to compile the source files into an executable:
    ```sh
    g++ main.cpp graph_logic.cpp -o QuantaGraph.exe
    ```

2.  **Run the application:**
    Once compiled, you can run the application by executing the generated file:
    ```sh
    .\QuantaGraph.exe
    ```

## Controls

*   **Press the [spacebar]** to cycle through the three different graph views.
*   After the final (16-node) graph is displayed, the application will show an exit message. Press any key to close the program.

## Workflow Resource Management Application

The dynamic workflow designer is an MVC frontend in `app/frontend/` backed by a Rails GraphQL application in `app/backend/`. The existing static demo at [docs/index.html](docs/index.html) remains independent. The static demo previews the designer's features with sample data (resource kinds, standard and editable costs, people charged per hour or per project, materials, planned dates, dependencies, and a cost timeline); run the app for the real thing. The same Rails backend and frontend server also host the PrismQuanta team chat at `/chat` (REST API under `/api`), which replaced the former Python/React chat app. The designer is available in English and Spanish, and works in any ISO 4217 currency: a project can price work in several currencies and total them in its own at planning exchange rates. It ships three example projects that mix technical and logistical work:
- a customer support center staffed by people and LLM agents;
- a smart intersection using cameras and an LLM signal-timing advisor;
- service hubs in three countries, costed in three currencies.

Every element is also a task, with a status, priority, assignee, notes, and tags. Teams share projects: owners manage members, editors change projects, viewers read them, and everyone's open designer picks up the others' changes within seconds. A Tasks view finds work across all your projects. Projects of up to 5,000 elements import in seconds, and the canvas and timeline draw only what is in view. The backend needs `DATABASE_PASSWORD` (there is no default), and chat sign-up stays closed until `CHAT_REGISTRATION_TOKEN` is set. See:
- [backend setup](app/backend/README.md);
- [frontend details](app/frontend/README.md);
- [the scaling assessment](docs/scaling-assessment.md), which covers how far projects scale and what to change next.

## Detailed Purpose

The primary purpose of this application is to demonstrate a method for representing a three-dimensional undirected network graph within the limitations of a standard terminal console. The rendering is done using only basic ASCII characters (`X`, `/`, `\`) and does not rely on colors or special graphics capabilities.

The third dimension (depth, or the z-axis) is simulated by varying the size of the nodes on the 2D console screen. Larger nodes are intended to be perceived as being closer to the viewer, while smaller nodes appear farther away. This technique, combined with occlusion (drawing nodes over the lines representing edges), creates a simple but effective illusion of depth.
