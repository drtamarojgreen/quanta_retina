#include "card.hpp"

#include <algorithm>
#include <array>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <stdexcept>

namespace sdd {

namespace {

std::string trim(const std::string& s) {
    const auto start = s.find_first_not_of(" \t\r\n");
    if (start == std::string::npos) return "";
    return s.substr(start, s.find_last_not_of(" \t\r\n") - start + 1);
}

std::vector<std::string> split(const std::string& text, char separator, size_t max_parts) {
    std::vector<std::string> parts;
    size_t start = 0;
    while (parts.size() + 1 < max_parts) {
        const auto at = text.find(separator, start);
        if (at == std::string::npos) break;
        parts.push_back(trim(text.substr(start, at - start)));
        start = at + 1;
    }
    parts.push_back(trim(text.substr(start)));
    return parts;
}

}  // namespace

// ---- Fact --------------------------------------------------------------------------------

Fact Fact::parse(const std::string& text, const std::string& source) {
    Fact fact;
    fact.source_ = source;
    std::istringstream in(text);
    std::string line;
    int number = 0;
    while (std::getline(in, line)) {
        ++number;
        const std::string content = trim(line);
        if (content.empty() || content[0] == '#') continue;
        const auto colon = content.find(':');
        if (colon == std::string::npos || colon == 0) {
            throw std::runtime_error(source + ":" + std::to_string(number) + ": expected 'key: value', got: " + content);
        }
        fact.values_.emplace(trim(content.substr(0, colon)), trim(content.substr(colon + 1)));
    }
    return fact;
}

Fact Fact::load(const std::string& path) {
    std::ifstream in(path);
    if (!in) throw std::runtime_error("cannot read fact " + path);
    std::stringstream buffer;
    buffer << in.rdbuf();
    return parse(buffer.str(), path);
}

std::string Fact::get(const std::string& key, const std::string& fallback) const {
    const auto it = values_.find(key);
    return it == values_.end() ? fallback : it->second;
}

std::string Fact::require(const std::string& key) const {
    const auto it = values_.find(key);
    if (it == values_.end()) throw std::runtime_error(source_ + ": missing required key '" + key + "'");
    return it->second;
}

double Fact::number(const std::string& key, double fallback) const {
    const auto value = get(key);
    if (value.empty()) return fallback;
    try { return std::stod(value); }
    catch (const std::exception&) { throw std::runtime_error(source_ + ": '" + key + "' is not a number: " + value); }
}

std::vector<std::string> Fact::all(const std::string& key) const {
    std::vector<std::string> out;
    const auto range = values_.equal_range(key);
    for (auto it = range.first; it != range.second; ++it) out.push_back(it->second);
    return out;
}

std::string Fact::requirement() const {
    std::string joined;
    for (const auto& part : all("requirement")) joined += (joined.empty() ? "" : " ") + part;
    return joined;
}

// ---- Repository --------------------------------------------------------------------------

namespace {

bool looks_binary(const std::string& content) { return content.find('\0') != std::string::npos; }

std::vector<std::string> git_files(const std::string& root) {
    const std::string command = "git -C \"" + root + "\" ls-files -z --cached --others --exclude-standard";
    FILE* pipe = popen((command + " 2>/dev/null").c_str(), "r");
    if (!pipe) throw std::runtime_error("cannot run git ls-files");
    std::string output;
    std::array<char, 8192> buffer{};
    size_t read = 0;
    while ((read = fread(buffer.data(), 1, buffer.size(), pipe)) > 0) output.append(buffer.data(), read);
    // A failed listing must not look like an empty, perfect repository.
    if (pclose(pipe) != 0) throw std::runtime_error("git ls-files failed in " + root + " (not a git repository, or git is unavailable)");
    std::vector<std::string> paths;
    size_t start = 0;
    for (size_t i = 0; i < output.size(); ++i) {
        if (output[i] == '\0') { paths.push_back(output.substr(start, i - start)); start = i + 1; }
    }
    return paths;
}

}  // namespace

Repository Repository::load(const std::string& root) {
    Repository repo;
    repo.root_ = root;
    constexpr std::uintmax_t max_bytes = 1 << 20;
    for (const auto& path : git_files(root)) {
        const auto full = std::filesystem::path(root) / path;
        std::error_code error;
        if (!std::filesystem::is_regular_file(full, error) || std::filesystem::file_size(full, error) > max_bytes) continue;
        std::ifstream in(full, std::ios::binary);
        std::stringstream buffer;
        buffer << in.rdbuf();
        const std::string content = buffer.str();
        if (looks_binary(content)) continue;
        SourceFile file{path, {}};
        std::istringstream lines(content);
        std::string line;
        while (std::getline(lines, line)) file.lines.push_back(line);
        repo.files_.push_back(std::move(file));
    }
    std::sort(repo.files_.begin(), repo.files_.end(), [](const SourceFile& a, const SourceFile& b) { return a.path < b.path; });
    if (repo.files_.empty()) throw std::runtime_error("no text files found in " + root);
    return repo;
}

Repository Repository::from_files(std::vector<SourceFile> files) {
    Repository repo;
    repo.root_ = "<memory>";
    repo.files_ = std::move(files);
    return repo;
}

const SourceFile* Repository::find(const std::string& path) const {
    for (const auto& file : files_) if (file.path == path) return &file;
    return nullptr;
}

std::vector<const SourceFile*> Repository::select(const std::vector<std::string>& includes, const std::vector<std::string>& excludes) const {
    std::vector<const SourceFile*> selected;
    for (const auto& file : files_) {
        const bool included = std::any_of(includes.begin(), includes.end(), [&](const std::string& g) { return glob_match(g, file.path); });
        const auto matches = [&](const std::string& g) { return glob_match(g, file.path); };
        const bool excluded = std::any_of(excludes.begin(), excludes.end(), matches) ||
                              std::any_of(global_excludes_.begin(), global_excludes_.end(), matches);
        if (included && !excluded) selected.push_back(&file);
    }
    return selected;
}

// "**/" matches any number of directories, "*" anything but "/", "?" one character.
bool glob_match(const std::string& glob, const std::string& path) {
    std::string pattern = "^";
    for (size_t i = 0; i < glob.size(); ++i) {
        const char c = glob[i];
        if (c == '*' && i + 1 < glob.size() && glob[i + 1] == '*') {
            const bool slash = i + 2 < glob.size() && glob[i + 2] == '/';
            pattern += slash ? "(.*/)?" : ".*";
            i += slash ? 2 : 1;
        } else if (c == '*') pattern += "[^/]*";
        else if (c == '?') pattern += "[^/]";
        else if (std::string(".+()[]{}^$|\\").find(c) != std::string::npos) { pattern += '\\'; pattern += c; }
        else pattern += c;
    }
    return std::regex_match(path, std::regex(pattern + "$"));
}

std::vector<Pattern> parse_patterns(const Fact& fact, const std::string& key) {
    std::vector<Pattern> patterns;
    for (const auto& line : fact.all(key)) {
        const auto parts = split(line, '|', 4);
        if (parts.size() != 4) throw std::runtime_error(fact.source() + ": '" + key + "' needs 'label | weight | flags | regex', got: " + line);
        if (parts[2] != "" && parts[2] != "icase") {
            throw std::runtime_error(fact.source() + ": '" + key + "' flags must be empty or 'icase', got '" + parts[2] + "' in: " + line);
        }
        auto flags = std::regex::ECMAScript;
        if (parts[2] == "icase") flags |= std::regex::icase;
        try {
            patterns.push_back({parts[0], std::stod(parts[1]), std::regex(parts[3], flags), parts[3]});
        } catch (const std::exception& error) {
            throw std::runtime_error(fact.source() + ": bad pattern '" + parts[0] + "': " + error.what());
        }
    }
    return patterns;
}

// ---- Card --------------------------------------------------------------------------------

CardResult Card::run(const Repository& repo, const Fact& fact) const {
    CardResult result;
    result.card = name();
    result.fact = fact.source();
    result.requirement = fact.requirement();
    result.weight = fact.number("weight", 1);
    result.pass_score = fact.number("pass_score", 0);
    inspect(repo, fact, result);
    result.score = std::clamp(score(fact, result), 0.0, 100.0);
    // A card that looked at nothing has verified nothing: that is a failure, not a perfect score.
    const auto scanned = result.metrics.find("files_scanned");
    if (scanned != result.metrics.end() && scanned->second == 0) {
        result.findings.push_back({fact.source(), 0, "empty_scope", "no files match this fact's include globs", 0});
        result.score = 0;
    }
    return result;
}

double Card::score(const Fact& fact, const CardResult& result) const { return penalty_score(fact, result); }

double penalty_score(const Fact& fact, const CardResult& result) {
    double weight = 0;
    for (const auto& finding : result.findings) weight += finding.weight;
    const double allowed = fact.number("allowed", 0);
    return 100.0 - fact.number("penalty", 5) * std::max(0.0, weight - allowed);
}

}  // namespace sdd
