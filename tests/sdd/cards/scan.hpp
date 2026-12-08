// Helpers shared by the pattern-based cards.
#pragma once
#include "card.hpp"

namespace sdd {

inline std::vector<const SourceFile*> files_in_scope(const Repository& repo, const Fact& fact) {
    return repo.select(fact.all("include"), fact.all("exclude"));
}

// "allow: <glob> | <label>" lets a finding of that label stand in matching files.
bool allowed_by(const Fact& fact, const std::string& path, const std::string& label);

// Runs every pattern over every line in scope, recording one finding per matching line.
void scan_patterns(const Repository& repo, const Fact& fact, const std::vector<Pattern>& patterns, CardResult& result);

std::string clip(const std::string& text, size_t width = 100);

}  // namespace sdd
