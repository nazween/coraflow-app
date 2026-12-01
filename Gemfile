# Ruby tools for the iOS release (see docs/runbooks/ios-release.md). The app itself is built with npm; this file
# only pins the two gems the release lanes need, so the GitHub Actions runner and any Mac use the same versions.
# Needs Ruby 3.2 or newer (fastlane 2.241 requires it). The workflow uses Ruby 3.3.
#
# To move to newer versions: change the number here, run "bundle update fastlane cocoapods" and commit Gemfile.lock.
source "https://rubygems.org"

gem "fastlane", "2.241.2"
gem "cocoapods", "1.17.0"
