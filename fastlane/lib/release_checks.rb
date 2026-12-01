# frozen_string_literal: true

# Pure checks used by the release lanes in ../Fastfile. Nothing in here talks to Apple, the network or the shell,
# so the rules can be tested on any machine (see ../tests/release_checks_test.rb). The Fastfile does the work that
# needs macOS (unzip, plutil, codesign, otool) and hands the results to these functions.
require "json"

module CoraFlowRelease
  # Raised for a rule that was broken. The Fastfile turns it into a fastlane error with the same message.
  class Error < StandardError; end

  APP_IDENTIFIER = "com.coracoraportal.staff"
  TEAM_ID = "AF3NXJY5P3"
  PORTAL_HOST = "portal.coracoraresorts.com"

  # Builds already on App Store Connect go up to 147. Everything new must be above them, so CI uses 200 + the
  # workflow run number and the lanes refuse anything below this.
  MIN_IOS_BUILD_NUMBER = 200
  MARKETING_VERSION_PATTERN = /\A3\.\d+\.\d+\z/.freeze
  REQUIRED_ASSOCIATED_DOMAINS = ["webcredentials:#{PORTAL_HOST}", "applinks:#{PORTAL_HOST}"].freeze

  # Android: the lowest versionCode the master plan allows (section 14).
  MIN_ANDROID_VERSION_CODE = 4

  module_function

  # Turns the text of IOS_BUILD_NUMBER into an Integer, or raises with a message that says what to do.
  def parse_build_number(raw, name: "IOS_BUILD_NUMBER", minimum: MIN_IOS_BUILD_NUMBER)
    text = raw.to_s.strip
    if text.empty?
      raise Error, "#{name} is not set. The workflow passes 200 plus the run number; on a Mac run " \
                   "`#{name}=#{minimum} bundle exec fastlane ios beta` (use a number that has not been uploaded yet)."
    end
    raise Error, "#{name} must be a whole number such as #{minimum}, got #{text.inspect}." unless text.match?(/\A[1-9][0-9]*\z/)

    number = text.to_i
    if number < minimum
      raise Error, "#{name} is #{number}, which is below #{minimum}. App Store Connect already holds builds up to " \
                   "147 for this app, so a number under #{minimum} would be refused or confused with an old build."
    end
    number
  end

  # Same rule for the Android versionCode (used by the guarded Android lane).
  def parse_version_code(raw, name: "ANDROID_VERSION_CODE")
    parse_build_number(raw, name: name, minimum: MIN_ANDROID_VERSION_CODE)
  end

  # The App Store Connect key arrives as a secret and may have its line breaks written as the two characters \n.
  # Returns the key with real line breaks. Never echoes the value: the error names only what is wrong.
  def normalize_api_key(raw, name: "APP_STORE_CONNECT_KEY_P8")
    text = raw.to_s.strip
    raise Error, "#{name} is not set. It must hold the full text of the App Store Connect API key (.p8) file." if text.empty?

    text = text.gsub('\n', "\n").gsub("\r\n", "\n")
    unless text.include?("BEGIN PRIVATE KEY") && text.include?("END PRIVATE KEY")
      raise Error, "#{name} does not look like a .p8 key: the BEGIN PRIVATE KEY / END PRIVATE KEY lines are missing."
    end
    "#{text}\n"
  end

  # True when the message is Apple (or match) saying the team has no room for another distribution certificate.
  def certificate_limit_message?(message)
    text = message.to_s
    [
      /maximum number of (available )?(distribution )?certificates/i,
      /reached the maximum/i,
      /already have a current .*certificate/i,
      /certificate.*(limit|too many)/i,
      /too many (distribution )?certificates/i
    ].any? { |pattern| text.match?(pattern) }
  end

  # pod install can end successfully but silently build React Native from source when the prebuilt download fails.
  # That app crashes at launch (a framework is missing), so a log that says so counts as a failure, unless the
  # project asked for a source build on purpose (ios.buildReactNativeFromSource in Podfile.properties.json) or the
  # person running the lane allowed it.
  def source_fallback_is_failure?(log, podfile_properties: {}, allow: false)
    return false if allow
    return false if podfile_properties.to_h["ios.buildReactNativeFromSource"].to_s == "true"

    log.to_s.include?("reverting to building from source")
  end

  # @rpath/Foo.framework/Foo lines from `otool -L` output -> ["Foo.framework"]
  def linked_frameworks(otool_output)
    otool_output.to_s.scan(%r{@rpath/([^/\s]+\.framework)/}).flatten.uniq.sort
  end

  def missing_frameworks(linked, embedded)
    (Array(linked) - Array(embedded)).sort
  end

  # What must be true about the finished IPA before it is uploaded. `info` is the app's Info.plist and
  # `entitlements` the entitlements the app is signed with, both as Hashes. Returns a list of plain sentences, empty
  # when everything is right.
  def ipa_problems(info:, entitlements:, build_number:)
    problems = []
    info = info.to_h
    entitlements = entitlements.to_h

    bundle_id = info["CFBundleIdentifier"]
    problems << "Bundle id is #{bundle_id.inspect}, expected #{APP_IDENTIFIER}." unless bundle_id == APP_IDENTIFIER

    version = info["CFBundleShortVersionString"].to_s
    unless version.match?(MARKETING_VERSION_PATTERN)
      problems << "Marketing version is #{version.inspect}, expected 3.x.y (3.0.0 for the first release)."
    end

    built = info["CFBundleVersion"].to_s
    problems << "Build number is #{built.inspect}, expected #{build_number}." unless built == build_number.to_s

    if entitlements.empty?
      problems << "The app carries no entitlements: it is unsigned or signed without the profile."
      return problems
    end

    aps = entitlements["aps-environment"]
    problems << "aps-environment is #{aps.inspect}, expected \"production\" (push would not work in TestFlight)." unless aps == "production"

    domains = Array(entitlements["com.apple.developer.associated-domains"])
    REQUIRED_ASSOCIATED_DOMAINS.each do |domain|
      problems << "Associated domain #{domain} is missing from the entitlements." unless domains.include?(domain)
    end

    problems << "get-task-allow is on: this is a development signature, not an App Store one." if entitlements["get-task-allow"] == true
    problems
  end
end
