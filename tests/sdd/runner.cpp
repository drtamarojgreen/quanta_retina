// SDD runner: loads every fact in tests/sdd/facts, runs its card over the repository, and
// scores the repository on the findings.
//
//   runner --root <repo> [--facts <dir>] [--evidence <dir>] [--checkout <ledger.md>] [--card <name>] [--show <n>]
//
// Exit status: 0 when the repository score reaches repository.fact's minimum_score and every
// card reaches its own pass_score; 1 otherwise; 2 on a usage or fact error.
#include <algorithm>
#include <chrono>
#include <cmath>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>

#include "cards/card.hpp"

namespace fs = std::filesystem;
using namespace sdd;

namespace {

struct Options {
    std::string root = ".", facts, evidence, checkout, only;
    size_t show = 8;
};

Options parse_options(int argc, char** argv) {
    Options options;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        const auto value = [&]() -> std::string {
            if (i + 1 >= argc) throw std::runtime_error(arg + " needs a value");
            return argv[++i];
        };
        if (arg == "--root") options.root = value();
        else if (arg == "--facts") options.facts = value();
        else if (arg == "--evidence") options.evidence = value();
        else if (arg == "--checkout") options.checkout = value();
        else if (arg == "--card") options.only = value();
        else if (arg == "--show") options.show = static_cast<size_t>(std::stoul(value()));
        else throw std::runtime_error("unknown option " + arg);
    }
    if (options.facts.empty()) options.facts = (fs::path(options.root) / "tests/sdd/facts").string();
    if (options.evidence.empty()) options.evidence = (fs::path(options.root) / "tests/sdd/evidence").string();
    return options;
}

std::string grade_for(const Fact& repository, double score) {
    for (const auto& band : repository.all("grade")) {  // "A | 90"
        const auto bar = band.find('|');
        if (bar != std::string::npos && score >= std::stod(band.substr(bar + 1))) return band.substr(0, band.find_last_not_of(' ', bar - 1) + 1);
    }
    return "F";
}

std::string fixed(double value, int digits = 1) {
    std::ostringstream out;
    out << std::fixed << std::setprecision(digits) << value;
    return out.str();
}

std::string json(const std::string& text) {
    std::string out = "\"";
    for (const char c : text) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\t': out += "\\t"; break;
            default:
                if (static_cast<unsigned char>(c) < 0x20) { char buf[8]; std::snprintf(buf, sizeof buf, "\\u%04x", c); out += buf; }
                else out += c;
        }
    }
    return out + "\"";
}

std::string git(const std::string& root, const std::string& args) {
    const std::string command = "git -C \"" + root + "\" " + args + " 2>/dev/null";
    std::unique_ptr<FILE, int (*)(FILE*)> pipe(popen(command.c_str(), "r"), pclose);
    std::string out;
    char buffer[256];
    while (pipe && fgets(buffer, sizeof buffer, pipe.get())) out += buffer;
    while (!out.empty() && (out.back() == '\n' || out.back() == ' ')) out.pop_back();
    return out;
}

std::string revision(const std::string& root) {
    const std::string sha = git(root, "rev-parse --short HEAD");
    if (sha.empty()) return "unknown";
    return sha + (git(root, "status --porcelain").empty() ? "" : " + uncommitted changes");
}

std::string utc_now() {
    const std::time_t now = std::chrono::system_clock::to_time_t(std::chrono::system_clock::now());
    char buffer[32];
    std::strftime(buffer, sizeof buffer, "%Y-%m-%d %H:%M UTC", std::gmtime(&now));
    return buffer;
}

void write_reports(const Options& options, const std::vector<CardResult>& results, double score, const std::string& grade,
                   double minimum, const std::string& rev, const std::string& when) {
    fs::create_directories(options.evidence);
    std::ofstream out(fs::path(options.evidence) / "report.json");
    out << "{\n  \"revision\": " << json(rev) << ",\n  \"generated_at\": " << json(when) << ",\n  \"score\": " << fixed(score, 2)
        << ",\n  \"grade\": " << json(grade) << ",\n  \"minimum_score\": " << fixed(minimum, 2) << ",\n  \"cards\": [\n";
    for (size_t c = 0; c < results.size(); ++c) {
        const auto& r = results[c];
        out << "    {\"card\": " << json(r.card) << ", \"fact\": " << json(r.fact) << ", \"weight\": " << r.weight << ", \"score\": " << fixed(r.score, 2)
            << ", \"pass_score\": " << r.pass_score << ", \"passed\": " << (r.passed() ? "true" : "false") << ",\n     \"metrics\": {";
        size_t m = 0;
        for (const auto& [key, value] : r.metrics) out << (m++ ? ", " : "") << json(key) << ": " << value;
        out << "},\n     \"findings\": [";
        for (size_t f = 0; f < r.findings.size(); ++f) {
            const auto& finding = r.findings[f];
            out << (f ? ",\n       " : "\n       ") << "{\"file\": " << json(finding.file) << ", \"line\": " << finding.line << ", \"label\": " << json(finding.label)
                << ", \"weight\": " << finding.weight << ", \"message\": " << json(finding.message) << "}";
        }
        out << "]}" << (c + 1 < results.size() ? "," : "") << "\n";
    }
    out << "  ]\n}\n";
}

std::string ledger_section(const std::vector<CardResult>& results, double score, const std::string& grade, double minimum,
                           const std::string& rev, const std::string& when) {
    std::ostringstream md;
    md << "<!-- sdd:evidence:start -->\n\n## Runner Evidence (generated)\n\n"
       << "Generated by `tests/sdd/run.sh --checkout` at " << when << " on `" << rev << "`. Do not edit by hand: rerun the runner.\n\n"
       << "**Repository score: " << fixed(score) << " / 100 (grade " << grade << ")**, minimum " << fixed(minimum, 0) << ".\n\n"
       << "| Card | Fact | Weight | Findings | Score | Pass at | Status |\n| --- | --- | --- | --- | --- | --- | --- |\n";
    for (const auto& r : results) {
        md << "| `" << r.card << "` | `" << fs::path(r.fact).filename().string() << "` | " << r.weight << " | " << r.findings.size() << " | "
           << fixed(r.score) << " | " << r.pass_score << " | " << (r.passed() ? "PASS" : "FAIL") << " |\n";
    }
    md << "\n";
    for (const auto& r : results) {
        if (r.findings.empty()) continue;
        md << "### " << r.card << ": top findings\n\n";
        for (size_t i = 0; i < std::min<size_t>(5, r.findings.size()); ++i) {
            const auto& f = r.findings[i];
            std::string message = f.message;
            std::replace(message.begin(), message.end(), '|', '/');
            md << "- `" << f.file << ":" << f.line << "` [" << f.label << "] " << message << "\n";
        }
        if (r.findings.size() > 5) md << "- …and " << r.findings.size() - 5 << " more (see `tests/sdd/evidence/report.json`)\n";
        md << "\n";
    }
    md << "<!-- sdd:evidence:end -->";
    return md.str();
}

void write_checkout(const std::string& ledger, const std::string& section) {
    std::ifstream in(ledger);
    std::stringstream buffer;
    buffer << in.rdbuf();
    std::string text = buffer.str();
    const std::string start = "<!-- sdd:evidence:start -->", end = "<!-- sdd:evidence:end -->";
    const auto a = text.find(start), b = text.find(end);
    if (a != std::string::npos && b != std::string::npos) text = text.substr(0, a) + section + text.substr(b + end.size());
    else text += "\n\n" + section + "\n";
    std::ofstream(ledger) << text;
}

}  // namespace

int main(int argc, char** argv) {
    Options options;
    std::vector<std::pair<fs::path, Fact>> facts;
    try {
        options = parse_options(argc, argv);
        for (const auto& entry : fs::directory_iterator(options.facts)) {
            if (entry.path().extension() == ".fact") facts.emplace_back(entry.path(), Fact::load(entry.path().string()));
        }
    } catch (const std::exception& error) {
        std::cerr << "sdd: " << error.what() << "\n";
        return 2;
    }
    std::sort(facts.begin(), facts.end(), [](const auto& a, const auto& b) { return a.first < b.first; });

    const auto repo_fact = std::find_if(facts.begin(), facts.end(), [](const auto& f) { return f.second.get("card") == "repository"; });
    if (repo_fact == facts.end()) { std::cerr << "sdd: no fact with 'card: repository' in " << options.facts << "\n"; return 2; }
    const Fact repository = repo_fact->second;

    Repository repo;
    try {
        repo = Repository::load(options.root);
    } catch (const std::exception& error) {
        std::cerr << "sdd: " << error.what() << "\n";
        return 2;
    }
    repo.exclude_everywhere(repository.all("exclude"));

    std::vector<CardResult> results;
    std::cout << "SDD: scoring " << repo.files().size() << " files in " << fs::absolute(options.root).lexically_normal().string() << "\n\n";
    for (const auto& [path, fact] : facts) {
        const std::string card_name = fact.get("card");
        if (card_name == "repository" || (!options.only.empty() && card_name != options.only)) continue;
        const auto card = make_card(card_name);
        if (!card) { std::cerr << "sdd: " << path.string() << ": unknown card '" << card_name << "'\n"; return 2; }
        try {
            results.push_back(card->run(repo, fact));
        } catch (const std::exception& error) {
            std::cerr << "sdd: " << path.string() << ": " << error.what() << "\n";
            return 2;
        }
        const auto& r = results.back();
        std::cout << (r.passed() ? "PASS" : "FAIL") << "  " << std::left << std::setw(16) << r.card << " score " << std::right << std::setw(5) << fixed(r.score)
                  << "  (pass at " << r.pass_score << ", weight " << r.weight << ")  " << r.findings.size() << " finding(s): " << card->summary() << "\n";
        for (const auto& [key, value] : r.metrics) std::cout << "      numeric_evidence: " << key << " = " << value << "\n";
        for (size_t i = 0; i < std::min(options.show, r.findings.size()); ++i) {
            const auto& f = r.findings[i];
            std::cout << "      " << f.file << ":" << f.line << "  [" << f.label << "]  " << f.message << "\n";
        }
        if (r.findings.size() > options.show) std::cout << "      …and " << r.findings.size() - options.show << " more\n";
        std::cout << "\n";
    }

    double weighted = 0, weights = 0;
    for (const auto& r : results) { weighted += r.score * r.weight; weights += r.weight; }
    const double score = weights > 0 ? weighted / weights : 0;
    const double minimum = repository.number("minimum_score", 0);
    const std::string grade = grade_for(repository, score);
    const bool cards_pass = std::all_of(results.begin(), results.end(), [](const CardResult& r) { return r.passed(); });
    const bool passed = !results.empty() && score >= minimum && cards_pass;

    std::cout << "numeric_evidence: cards_executed = " << results.size() << "\n"
              << "numeric_evidence: repository_score = " << fixed(score, 2) << "\n"
              << "Repository score: " << fixed(score) << " / 100 (grade " << grade << "), minimum " << fixed(minimum, 0) << ": "
              << (passed ? "PASS" : "FAIL") << "\n";

    const std::string rev = revision(options.root), when = utc_now();
    write_reports(options, results, score, grade, minimum, rev, when);
    if (!options.checkout.empty()) write_checkout(options.checkout, ledger_section(results, score, grade, minimum, rev, when));
    return passed ? 0 : 1;
}
