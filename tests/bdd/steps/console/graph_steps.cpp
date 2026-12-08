// Step definitions and a small Gherkin runner for the console graph renderer.
//
// Reads the .feature files given on the command line (see tests/bdd/run.sh), matches each
// step against the definitions below, and exits non-zero when any scenario fails or uses an
// undefined step. Checks are explicit rather than assert(), so they still run under NDEBUG.
//
//   g++ -std=c++17 -I src tests/bdd/steps/console/graph_steps.cpp src/graph_logic.cpp -o bdd_console
//   ./bdd_console tests/bdd/features/console/*.feature
#include "graph_logic.h"

#include <algorithm>
#include <fstream>
#include <functional>
#include <iostream>
#include <regex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

struct StepFailure : std::runtime_error { using std::runtime_error::runtime_error; };

struct World { GraphRenderer renderer; };

void expect(bool condition, const std::string& message) {
    if (!condition) throw StepFailure(message);
}

using StepBody = std::function<void(World&, const std::smatch&)>;
struct StepDefinition { std::regex pattern; std::string source; StepBody body; };

std::vector<StepDefinition>& registry() {
    static std::vector<StepDefinition> steps;
    return steps;
}

void step(const std::string& pattern, StepBody body) {
    registry().push_back({std::regex("^" + pattern + "$"), pattern, std::move(body)});
}

void define_steps() {
    step(R"(the graph renderer is initialized)", [](World&, const std::smatch&) {});

    step(R"(I load graph version (\d+))", [](World& w, const std::smatch& m) {
        w.renderer.loadGraph(std::stoi(m[1]));
    });

    step(R"(the graph should have (\d+) nodes)", [](World& w, const std::smatch& m) {
        const auto actual = w.renderer.getGraph().nodes.size();
        expect(actual == std::stoul(m[1]), "expected " + std::string(m[1]) + " nodes, found " + std::to_string(actual));
    });

    step(R"(the graph should have (\d+) edges)", [](World& w, const std::smatch& m) {
        const auto actual = w.renderer.getGraph().edges.size();
        expect(actual == std::stoul(m[1]), "expected " + std::string(m[1]) + " edges, found " + std::to_string(actual));
    });

    step(R"re(node with id (\d+) should have label "([^"]*)")re", [](World& w, const std::smatch& m) {
        const int id = std::stoi(m[1]);
        const auto& nodes = w.renderer.getGraph().nodes;
        const auto it = std::find_if(nodes.begin(), nodes.end(), [id](const Node& node) { return node.id == id; });
        expect(it != nodes.end(), "no node with id " + std::string(m[1]));
        expect(it->label == m[2], "node " + std::string(m[1]) + " is labelled \"" + it->label + "\", expected \"" + std::string(m[2]) + "\"");
    });

    // The graph is undirected, so either orientation counts.
    step(R"(an edge should exist between node (\d+) and node (\d+))", [](World& w, const std::smatch& m) {
        const int from = std::stoi(m[1]), to = std::stoi(m[2]);
        const auto& edges = w.renderer.getGraph().edges;
        const bool found = std::any_of(edges.begin(), edges.end(), [from, to](const Edge& e) {
            return (e.from == from && e.to == to) || (e.from == to && e.to == from);
        });
        expect(found, "no edge between node " + std::string(m[1]) + " and node " + std::string(m[2]));
    });

    step(R"(every edge should connect two existing nodes)", [](World& w, const std::smatch&) {
        const auto& graph = w.renderer.getGraph();
        for (const auto& e : graph.edges) {
            for (int end : {e.from, e.to}) {
                const bool exists = std::any_of(graph.nodes.begin(), graph.nodes.end(), [end](const Node& n) { return n.id == end; });
                expect(exists, "edge references missing node " + std::to_string(end));
            }
        }
    });

    step(R"(node ids should be unique)", [](World& w, const std::smatch&) {
        std::vector<int> ids;
        for (const auto& n : w.renderer.getGraph().nodes) ids.push_back(n.id);
        std::sort(ids.begin(), ids.end());
        expect(std::adjacent_find(ids.begin(), ids.end()) == ids.end(), "duplicate node ids");
    });

    step(R"(no edge should connect a node to itself)", [](World& w, const std::smatch&) {
        for (const auto& e : w.renderer.getGraph().edges)
            expect(e.from != e.to, "self-loop on node " + std::to_string(e.from));
    });
}

std::string trim(const std::string& s) {
    const auto start = s.find_first_not_of(" \t\r");
    if (start == std::string::npos) return "";
    return s.substr(start, s.find_last_not_of(" \t\r") - start + 1);
}

struct Scenario { std::string name; std::vector<std::pair<int, std::string>> steps; };

std::vector<std::string> table_cells(const std::string& row) {
    std::vector<std::string> cells;
    std::stringstream stream(row.substr(1));
    std::string cell;
    while (std::getline(stream, cell, '|')) cells.push_back(trim(cell));
    if (!cells.empty() && cells.back().empty()) cells.pop_back();
    return cells;
}

// Parses Feature/Background/Scenario/Scenario Outline blocks. Background steps run before
// every scenario; each Examples row of an outline becomes a scenario with <column> filled in.
std::vector<Scenario> parse_feature(const std::string& path) {
    std::ifstream in(path);
    if (!in) throw std::runtime_error("cannot open " + path);
    std::vector<Scenario> scenarios;
    std::vector<std::pair<int, std::string>> background;
    Scenario outline;
    std::vector<std::string> header;
    enum { None, InBackground, InScenario, InOutline, InExamples } mode = None;
    std::string line;
    int number = 0;
    static const std::regex keyword(R"(^(Given|When|Then|And|But|\*)\s+(.*)$)");
    auto fail = [&](const std::string& why) { throw std::runtime_error(path + ":" + std::to_string(number) + ": " + why); };
    auto close_outline = [&]() {
        if (mode == InOutline || (mode == InExamples && header.empty())) fail("Scenario Outline \"" + outline.name + "\" has no Examples rows");
    };
    while (std::getline(in, line)) {
        ++number;
        const std::string text = trim(line);
        if (text.empty() || text[0] == '#' || text[0] == '@') continue;
        if (text.rfind("Feature:", 0) == 0) continue;
        if (text.rfind("Background:", 0) == 0) { close_outline(); mode = InBackground; continue; }
        if (text.rfind("Scenario Outline:", 0) == 0 || text.rfind("Scenario Template:", 0) == 0) {
            close_outline();
            outline = {trim(text.substr(text.find(':') + 1)), background};
            header.clear();
            mode = InOutline;
            continue;
        }
        if (text.rfind("Scenario:", 0) == 0 || text.rfind("Example:", 0) == 0) {
            close_outline();
            scenarios.push_back({trim(text.substr(text.find(':') + 1)), background});
            mode = InScenario;
            continue;
        }
        if (text.rfind("Examples:", 0) == 0 || text.rfind("Scenarios:", 0) == 0) {
            if (mode != InOutline && mode != InExamples) fail("Examples outside a Scenario Outline");
            mode = InExamples; header.clear(); continue;
        }
        if (mode == InExamples && text[0] == '|') {
            const auto cells = table_cells(text);
            if (header.empty()) { header = cells; continue; }
            Scenario row = outline;
            std::string label;
            for (size_t i = 0; i < header.size() && i < cells.size(); ++i) label += (i ? ", " : "") + header[i] + " = " + cells[i];
            row.name += " (" + label + ")";
            for (auto& [step_line, step_text] : row.steps) {
                for (size_t i = 0; i < header.size() && i < cells.size(); ++i) {
                    const std::string placeholder = "<" + header[i] + ">";
                    for (size_t at; (at = step_text.find(placeholder)) != std::string::npos;) step_text.replace(at, placeholder.size(), cells[i]);
                }
            }
            scenarios.push_back(row);
            continue;
        }
        std::smatch m;
        if (std::regex_match(text, m, keyword) && mode != None && mode != InExamples) {
            if (mode == InBackground) background.emplace_back(number, m[2]);
            else if (mode == InScenario) scenarios.back().steps.emplace_back(number, m[2]);
            else outline.steps.emplace_back(number, m[2]);
            continue;
        }
        if (mode == None) continue; // free-form feature description
        // Anything else inside a scenario (a misspelt keyword, a data table, a doc string)
        // would otherwise be skipped silently and let the scenario pass untested.
        fail("unrecognised line: " + text);
    }
    close_outline();
    for (const auto& scenario : scenarios)
        if (scenario.steps.empty()) throw std::runtime_error(path + ": scenario \"" + scenario.name + "\" has no steps");
    return scenarios;
}

bool run_scenario(const std::string& file, const Scenario& scenario) {
    World world;
    for (const auto& [line, text] : scenario.steps) {
        const StepDefinition* match = nullptr;
        std::smatch captures;
        for (const auto& definition : registry()) {
            if (std::regex_match(text, captures, definition.pattern)) { match = &definition; break; }
        }
        try {
            if (!match) throw StepFailure("undefined step");
            match->body(world, captures);
        } catch (const std::exception& error) {
            std::cout << "  FAILED  " << scenario.name << "\n          " << file << ":" << line << " " << text << "\n          " << error.what() << "\n";
            return false;
        }
    }
    std::cout << "  passed  " << scenario.name << "\n";
    return true;
}

}  // namespace

int main(int argc, char** argv) {
    if (argc < 2) {
        std::cerr << "usage: " << argv[0] << " <file.feature>...\n";
        return 2;
    }
    define_steps();
    int passed = 0, failed = 0;
    for (int i = 1; i < argc; ++i) {
        std::vector<Scenario> scenarios;
        try { scenarios = parse_feature(argv[i]); }
        catch (const std::exception& error) { std::cerr << error.what() << "\n"; return 2; }
        std::cout << argv[i] << "\n";
        for (const auto& scenario : scenarios) (run_scenario(argv[i], scenario) ? passed : failed)++;
    }
    std::cout << passed + failed << " scenarios (" << passed << " passed, " << failed << " failed)\n";
    return failed == 0 && passed > 0 ? 0 : 1;
}
