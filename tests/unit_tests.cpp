// Unit tests for the console graph renderer. Checks are explicit (not assert()), so they
// still run in optimised builds compiled with -DNDEBUG.
#include "../src/graph_logic.h"
#include <iostream>
#include <string>

namespace {

int failures = 0;

void expect_size(size_t actual, size_t expected, const std::string& what) {
    if (actual == expected) return;
    ++failures;
    std::cout << "FAILED: " << what << ": expected " << expected << ", got " << actual << std::endl;
}

void check_version(int version, size_t nodes, size_t edges) {
    GraphRenderer renderer;
    renderer.loadGraph(version);
    const auto& graph = renderer.getGraph();
    const int before = failures;
    expect_size(graph.nodes.size(), nodes, "graph " + std::to_string(version) + " nodes");
    expect_size(graph.edges.size(), edges, "graph " + std::to_string(version) + " edges");
    if (failures == before) std::cout << "PASSED: test_loadGraph_version" << version << std::endl;
}

}  // namespace

int main() {
    std::cout << "Running unit tests..." << std::endl;
    check_version(0, 4, 3);
    check_version(1, 8, 9);
    check_version(2, 16, 24);
    std::cout << (failures == 0 ? "All unit tests passed." : "Some unit tests failed.") << std::endl;
    return failures == 0 ? 0 : 1;
}
