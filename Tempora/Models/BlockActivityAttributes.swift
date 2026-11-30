import ActivityKit
import Foundation

struct BlockActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var title: String
        var start: Date
        var end: Date
    }
    var blockID: String
}
